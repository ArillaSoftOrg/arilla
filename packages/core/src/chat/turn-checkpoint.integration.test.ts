/**
 * Model turu checkpoint'i (karar 0233, `CHAT_TURN_V3`) — gercek yerel Postgres, sahte model.
 * Yanit kaydedildikten sonra cokme: devralan cagri Gemini'yi TEKRAR cagirmaz; checkpoint yoksa
 * ve tavan doluysa deterministik yedek. Bayrak kapaliyken tur kaydi yazilmaz.
 */
import type { Database } from "@arilla/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import type { ChatInterpreter } from "./interpreter.ts";
import { createConversation, loadConversation, processPendingTurn } from "./service.ts";

process.env.CHAT_TURNS_PER_HOUR = "200";

// Yalniz harf: rakamli-harfli metin gizlilik suzgecine takilir ve sahte model atlanir.
const run = `ck${Date.now()
  .toString(36)
  .replace(/[0-9]/g, (d) => "abcdefghij"[Number(d)] ?? "x")}`;
let db: Database;
let userId = 0;
const USAGE = { inputTokens: 5, outputTokens: 5, thoughtTokens: 0, totalTokens: 10 };

function counting(value: unknown) {
  const calls = { count: 0 };
  const interpreter: ChatInterpreter = {
    modelVersion: "test-model",
    async interpret(_request, opts) {
      calls.count += 1;
      opts?.onCall?.({ modelVersion: "test-model", httpStatus: 200, usage: USAGE });
      return { value, usage: USAGE, modelVersion: "test-model" };
    },
  };
  return { interpreter, calls };
}

const searchTurn = {
  action: "search",
  message: "Arıyorum.",
  question: null,
  intent: { reset: false, remove: [], query: `${run} laptop`, brand: "Lenovo" },
};

const usageRows = () =>
  withOwnerClient(async (c) => {
    const r = await c.query("SELECT count(*)::int AS n FROM api_usage WHERE user_id = $1", [
      userId,
    ]);
    return r.rows[0].n as number;
  });

const turnRow = (conversationId: string) =>
  withOwnerClient(async (c) => {
    const r = await c.query(
      "SELECT state, outcome, model_calls, intent IS NOT NULL AS has_checkpoint, finished_at IS NOT NULL AS finished FROM chat_turn WHERE conversation_id = $1 ORDER BY user_message_seq DESC LIMIT 1",
      [conversationId],
    );
    return r.rows[0] as
      | {
          state: string;
          outcome: string | null;
          model_calls: number;
          has_checkpoint: boolean;
          finished: boolean;
        }
      | undefined;
  });

async function newConversation(): Promise<string> {
  const created = await createConversation(db, { userId, message: `${run} lenovo laptop` });
  if (created.status !== "created") throw new Error(created.status);
  return created.conversationId;
}

/** Yanit yazilmadan cokmus gibi: asistan mesaji silinir, kiralar sure asimina dusurulur. */
const simulateCrashAfterCheckpoint = (conversationId: string) =>
  withOwnerClient(async (c) => {
    await c.query("DELETE FROM chat_message WHERE conversation_id = $1 AND role = 'assistant'", [
      conversationId,
    ]);
    await c.query(
      "UPDATE conversation SET message_count = 1, current_search_intent = NULL, processing_until = NULL WHERE id = $1",
      [conversationId],
    );
    await c.query(
      "UPDATE chat_turn SET state = 'routed', outcome = NULL, finished_at = NULL, lease_until = now() - interval '1 second' WHERE conversation_id = $1",
      [conversationId],
    );
  });

beforeAll(async () => {
  db = getTestDb();
  userId = await withOwnerClient(async (c) => {
    const r = await c.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
      `${run}@example.test`,
    ]);
    return Number(r.rows[0].id);
  });
});

beforeEach(() => {
  process.env.CHAT_DISCOVERY_ENABLED = "true";
  process.env.CHAT_TURN_V3 = "true";
});

afterEach(() => {
  delete process.env.CHAT_TURN_V3;
});

afterAll(async () => {
  await withOwnerClient(async (c) => {
    await c.query("DELETE FROM conversation WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM api_usage WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM app_user WHERE id = $1", [userId]);
  });
});

describe("model turn checkpoint (decision 0233)", () => {
  it("records the turn and checkpoints the model answer", async () => {
    const id = await newConversation();
    const { interpreter, calls } = counting(searchTurn);
    const result = await processPendingTurn(db, { userId, conversationId: id, interpreter });
    expect(result).toMatchObject({ status: "answered", action: "search" });
    expect(calls.count).toBe(1);
    expect(await turnRow(id)).toMatchObject({
      state: "done",
      outcome: "ok",
      model_calls: 1,
      has_checkpoint: true,
      finished: true,
    });
  });

  it("a takeover after the checkpoint does not call the model again", async () => {
    const id = await newConversation();
    const first = counting(searchTurn);
    await processPendingTurn(db, { userId, conversationId: id, interpreter: first.interpreter });
    const usageAfterFirst = await usageRows();
    await simulateCrashAfterCheckpoint(id);

    const second = counting({ action: "search", message: "farklı", question: null, intent: {} });
    const result = await processPendingTurn(db, {
      userId,
      conversationId: id,
      interpreter: second.interpreter,
    });
    expect(result).toMatchObject({ status: "answered", action: "search" });
    expect(second.calls.count).toBe(0);
    expect(await usageRows()).toBe(usageAfterFirst);
    const view = await loadConversation(db, { userId, conversationId: id });
    expect(view?.currentIntent).toMatchObject({ query: `${run} laptop`, brand: "Lenovo" });
    expect(await turnRow(id)).toMatchObject({ state: "done", model_calls: 1 });
  });

  it("without a checkpoint and with the call cap reached, falls back without a model call", async () => {
    const id = await newConversation();
    const first = counting(searchTurn);
    await processPendingTurn(db, { userId, conversationId: id, interpreter: first.interpreter });
    await simulateCrashAfterCheckpoint(id);
    await withOwnerClient((c) =>
      c.query("UPDATE chat_turn SET intent = NULL, model_calls = 2 WHERE conversation_id = $1", [
        id,
      ]),
    );
    const second = counting(searchTurn);
    const result = await processPendingTurn(db, {
      userId,
      conversationId: id,
      interpreter: second.interpreter,
    });
    expect(result.status).toBe("answered");
    expect(second.calls.count).toBe(0);
  });

  it("writes no turn record while the flag is off", async () => {
    delete process.env.CHAT_TURN_V3;
    const id = await newConversation();
    const { interpreter, calls } = counting(searchTurn);
    await processPendingTurn(db, { userId, conversationId: id, interpreter });
    expect(calls.count).toBe(1);
    expect(await turnRow(id)).toBeUndefined();
  });
});
