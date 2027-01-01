/**
 * Decision 0411 against a real local Postgres with a fake model: a restricted request is answered
 * without any model call, is never replayed into a later turn, and records nothing.
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import type { ChatInterpreter, InterpretRequest } from "./interpreter.ts";
import {
  createConversation,
  loadConversation,
  processPendingTurn,
  submitUserMessage,
} from "./service.ts";

process.env.CHAT_TURNS_PER_HOUR = "200";
process.env.CHAT_DISCOVERY_ENABLED = "true";

const run = `ag${Date.now()
  .toString(36)
  .replace(/[0-9]/g, (d) => "abcdefghij"[Number(d)] ?? "x")}`;
const USAGE = { inputTokens: 5, outputTokens: 5, thoughtTokens: 0, totalTokens: 10 };
let db: Database;
let userId = 0;

function recording(query: string) {
  const requests: InterpretRequest[] = [];
  const interpreter: ChatInterpreter = {
    modelVersion: "test-model",
    async interpret(request, opts) {
      requests.push(request);
      opts?.onCall?.({ modelVersion: "test-model", httpStatus: 200, usage: USAGE });
      const value = {
        action: "search",
        message: "Arıyorum.",
        question: null,
        intent: { reset: false, remove: [], query },
      };
      return { value, usage: USAGE, modelVersion: "test-model" };
    },
  };
  return { requests, interpreter };
}

async function start(message: string) {
  const created = await createConversation(db, { userId, message });
  if (created.status !== "created") throw new Error(created.status);
  return created.conversationId;
}

const lastReply = async (conversationId: string) =>
  (await loadConversation(db, { userId, conversationId }))?.messages.at(-1);

beforeAll(async () => {
  db = getTestDb();
  userId = await withOwnerClient(async (c) => {
    const r = await c.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
      `${run}@example.test`,
    ]);
    return Number(r.rows[0].id);
  });
});

afterAll(async () => {
  await withOwnerClient(async (c) => {
    await c.query("DELETE FROM conversation WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM api_usage WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM app_user WHERE id = $1", [userId]);
  });
});

describe("adult content guard in chat", () => {
  it("refuses without a model call and does not replay the request afterwards", async () => {
    const id = await start("erotik dükkân ürünleri");
    const model = recording("parfüm");
    await processPendingTurn(db, { userId, conversationId: id, interpreter: model.interpreter });
    expect(model.requests).toHaveLength(0);
    const reply = await lastReply(id);
    expect(reply?.kind).toBe("notice");
    expect(reply?.content).toContain("arayamıyorum");

    await submitUserMessage(db, {
      userId,
      conversationId: id,
      request: { kind: "text", text: "peki parfüm göster" },
    });
    await processPendingTurn(db, { userId, conversationId: id, interpreter: model.interpreter });
    expect(model.requests).toHaveLength(1);
    expect(JSON.stringify(model.requests[0]?.messages)).not.toContain("dükkân");
  });

  it("refuses when only the model's reading names a restricted product", async () => {
    const id = await start("yatak odası için o bilinen şeyler");
    const model = recording("fantezi iç giyim");
    await processPendingTurn(db, { userId, conversationId: id, interpreter: model.interpreter });
    const reply = await lastReply(id);
    expect(reply?.kind).toBe("notice");
    expect(reply?.content).toContain("arayamıyorum");
  });

  it("asks what a bare ambiguous word is for", async () => {
    const id = await start("vibratör");
    const model = recording("vibratör");
    await processPendingTurn(db, { userId, conversationId: id, interpreter: model.interpreter });
    expect(model.requests).toHaveLength(0);
    expect((await lastReply(id))?.content).toContain("ne için");
  });

  it("searches an ordinary gift request", async () => {
    const id = await start("eşime hediye parfüm");
    const model = recording("parfüm");
    await processPendingTurn(db, { userId, conversationId: id, interpreter: model.interpreter });
    expect(model.requests).toHaveLength(1);
    expect((await lastReply(id))?.kind).toBe("search");
  });
});
