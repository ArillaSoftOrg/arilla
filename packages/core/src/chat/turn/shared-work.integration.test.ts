/**
 * Yarım kalan turların kurtarılması (karar 0390) — gerçek yerel Postgres, sahte model.
 * Senaryolar: süreç ölmeden önce hiç çağrı yok; çağrıdan sonra kesinti; eşzamanlı işleme.
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../../test-db.ts";
import type { ChatInterpreter } from "../interpreter.ts";
import { createConversation, processPendingTurn } from "../service.ts";
import { recoverPendingTurns } from "./shared-work.ts";

process.env.CHAT_TURNS_PER_HOUR = "200";

const run = `rc${Date.now()
  .toString(36)
  .replace(/[0-9]/g, (d) => "abcdefghij"[Number(d)] ?? "x")}`;
const USAGE = { inputTokens: 5, outputTokens: 5, thoughtTokens: 0, totalTokens: 10 };
const ENV = { CHAT_DISCOVERY_ENABLED: "true" };
let db: Database;
let userId = 0;

function counting() {
  const calls = { count: 0 };
  const interpreter: ChatInterpreter = {
    modelVersion: "test-model",
    async interpret(_request, opts) {
      calls.count += 1;
      await new Promise((resolve) => setTimeout(resolve, 50));
      opts?.onCall?.({ modelVersion: "test-model", httpStatus: 200, usage: USAGE });
      const value = {
        action: "search",
        message: "Arıyorum.",
        question: null,
        intent: { reset: false, remove: [], query: `${run} laptop` },
      };
      return { value, usage: USAGE, modelVersion: "test-model" };
    },
  };
  return { interpreter, calls };
}

/** Başka testlerin bekleyen sohbetleri sonucu etkilemesin: yalnız bu sohbet pencereye girer. */
async function pendingConversation(ageSeconds: number): Promise<string> {
  const created = await createConversation(db, { userId, message: `${run} lenovo laptop` });
  if (created.status !== "created") throw new Error(created.status);
  await withOwnerClient(async (c) => {
    await c.query(
      "UPDATE chat_message SET created_at = now() - interval '2 hours' WHERE conversation_id <> $1",
      [created.conversationId],
    );
    await c.query(
      "UPDATE chat_message SET created_at = now() - make_interval(secs => $2) WHERE conversation_id = $1",
      [created.conversationId, ageSeconds],
    );
  });
  return created.conversationId;
}

const assistantCount = (id: string) =>
  withOwnerClient(async (c) => {
    const r = await c.query(
      "SELECT count(*)::int AS n FROM chat_message WHERE conversation_id = $1 AND role = 'assistant'",
      [id],
    );
    return r.rows[0].n as number;
  });

beforeAll(async () => {
  db = getTestDb();
  process.env.CHAT_DISCOVERY_ENABLED = "true";
  process.env.CHAT_TURN_V3 = "true";
  userId = await withOwnerClient(async (c) => {
    const r = await c.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
      `${run}@example.test`,
    ]);
    return Number(r.rows[0].id);
  });
});

afterAll(async () => {
  delete process.env.CHAT_TURN_V3;
  await withOwnerClient(async (c) => {
    await c.query("DELETE FROM conversation WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM api_usage WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM app_user WHERE id = $1", [userId]);
  });
});

describe("shared turn recovery (decision 0390)", () => {
  it("finishes a turn nobody ran, exactly once", async () => {
    const id = await pendingConversation(120);
    const { interpreter, calls } = counting();
    const first = await recoverPendingTurns(db, { interpreter, env: ENV });
    const second = await recoverPendingTurns(db, { interpreter, env: ENV });
    expect(first).toMatchObject({ turns: 1, withoutModel: 0 });
    expect(second.turns).toBe(0);
    expect(calls.count).toBe(1);
    expect(await assistantCount(id)).toBe(1);
  });

  it("leaves a fresh message to its own request", async () => {
    const id = await pendingConversation(5);
    const { interpreter, calls } = counting();
    expect((await recoverPendingTurns(db, { interpreter, env: ENV })).turns).toBe(0);
    expect(calls.count).toBe(0);
    expect(await assistantCount(id)).toBe(0);
  });

  it("never repeats a model call whose outcome is unknown", async () => {
    const id = await pendingConversation(120);
    // Süreç çağrıdan sonra, sonuç yazılmadan ölmüş: sayaç artmış, checkpoint yok, kira dolmuş.
    await withOwnerClient((c) =>
      c.query(
        `INSERT INTO chat_turn (conversation_id, user_message_seq, state, model_calls, lease_until)
         VALUES ($1, 1, 'routed', 1, now() - interval '1 second')`,
        [id],
      ),
    );
    const { interpreter, calls } = counting();
    const result = await recoverPendingTurns(db, { interpreter, env: ENV });
    expect(result).toMatchObject({ turns: 1, withoutModel: 1 });
    expect(calls.count).toBe(0);
    expect(await assistantCount(id)).toBe(1);
  });

  it("calls the model once when two workers race for the same message", async () => {
    const id = await pendingConversation(120);
    const { interpreter, calls } = counting();
    await Promise.all([
      processPendingTurn(db, { userId, conversationId: id, interpreter }),
      recoverPendingTurns(db, { interpreter, env: ENV }),
    ]);
    expect(calls.count).toBe(1);
    expect(await assistantCount(id)).toBe(1);
  });

  it("does nothing when rolled back with TURN_WORK=legacy", async () => {
    const id = await pendingConversation(120);
    const { interpreter, calls } = counting();
    const result = await recoverPendingTurns(db, {
      interpreter,
      env: { ...ENV, TURN_WORK: "legacy" },
    });
    expect(result).toEqual({ turns: 0, withoutModel: 0, research: 0 });
    expect(calls.count).toBe(0);
    expect(await assistantCount(id)).toBe(0);
  });
});
