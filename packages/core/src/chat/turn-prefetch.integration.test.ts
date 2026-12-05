/**
 * Asamali yanit (karar 0247): CHAT_SSE acik ve internet aramasi kapaliyken arama turu, kapanmadan
 * once varsayilan sekmenin snapshot'ini hesaplar; olay gunlugu stage(interpreted) -> stage(searching)
 * -> results -> done sirasindadir. Kapaliyken davranis degismez.
 */
import type { Database } from "@arilla/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import type { ChatInterpreter } from "./interpreter.ts";
import { createConversation, processPendingTurn } from "./service.ts";
import { ensureTurn, readTurnEvents, viewKeyOf } from "./turn-store.ts";

process.env.CHAT_TURNS_PER_HOUR = "200";

const run = `pf${Date.now()
  .toString(36)
  .replace(/[0-9]/g, (d) => "abcdefghij"[Number(d)] ?? "x")}`;
let db: Database;
let userId = 0;
const USAGE = { inputTokens: 10, outputTokens: 5, thoughtTokens: 0, totalTokens: 15 };

const interpreter: ChatInterpreter = {
  modelVersion: "test-model",
  async interpret(_request, opts) {
    opts?.onCall?.({ modelVersion: "test-model", httpStatus: 200, usage: USAGE });
    return {
      value: {
        action: "search",
        message: "Arıyorum.",
        question: null,
        intent: { reset: true, remove: [], query: `${run} laptop` },
      },
      usage: USAGE,
      modelVersion: "test-model",
    };
  },
};

const snapshotState = (turnId: string) =>
  withOwnerClient(async (c) =>
    (
      await c.query("SELECT state FROM chat_turn_result WHERE turn_id = $1 AND view_key = $2", [
        turnId,
        viewKeyOf("secilen", 1),
      ])
    ).rows.map((r) => r.state),
  );

beforeAll(async () => {
  db = getTestDb();
  userId = await withOwnerClient(async (c) =>
    Number(
      (
        await c.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
          `${run}@example.test`,
        ])
      ).rows[0].id,
    ),
  );
});

beforeEach(() => {
  process.env.CHAT_DISCOVERY_ENABLED = "true";
  process.env.CHAT_TURN_V3 = "true";
  delete process.env.WEB_SEARCH_ENABLED;
});

afterEach(() => {
  delete process.env.CHAT_TURN_V3;
  delete process.env.CHAT_SSE;
});

afterAll(async () => {
  await withOwnerClient(async (c) => {
    await c.query("DELETE FROM conversation WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM api_usage WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM app_user WHERE id = $1", [userId]);
  });
});

async function turn() {
  const created = await createConversation(db, { userId, message: `${run} laptop` });
  if (created.status !== "created") throw new Error(created.status);
  await processPendingTurn(db, { userId, conversationId: created.conversationId, interpreter });
  return ensureTurn(db, created.conversationId, 1);
}

describe("in-turn results prefetch (decision 0247)", () => {
  it("computes the default snapshot before closing and logs the stages in order", async () => {
    process.env.CHAT_SSE = "on";
    const t = await turn();
    expect(await snapshotState(t.id)).toEqual(["ready"]);
    const events = await readTurnEvents(db, t.id, 0);
    const kinds = events.map((e) =>
      e.kind === "stage" ? `stage:${String(e.payload.stage)}` : e.kind,
    );
    expect(kinds).toEqual(["stage:interpreted", "stage:searching", "results", "done"]);
  });

  it("leaves the turn unchanged while the flag is off", async () => {
    const t = await turn();
    expect(await snapshotState(t.id)).toEqual([]);
    const kinds = (await readTurnEvents(db, t.id, 0)).map((e) => e.kind);
    expect(kinds).toEqual(["stage", "done"]);
  });
});
