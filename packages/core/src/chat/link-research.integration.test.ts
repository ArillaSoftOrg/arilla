import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { ensureLinkResearch } from "./link-research.ts";

const env = {
  CHAT_RESEARCH: "true",
  CHAT_RESEARCH_USERS: "*",
  CHAT_DIRECTOR: "on",
  CHAT_DIRECTOR_USERS: "*",
};
let db: Database;
let userId: number;
let conversationId: string;
const link = {
  requestId: null,
  errorCode: "queue_unavailable",
  normalizedUrl: "https://www.zara.com/tr/tr/siyah-deri-omuz-cantasi-p12345.html",
  remainderText: "",
  preferences: {},
};
const messages = [{ seq: 2, role: "assistant", kind: "notice", link }] as never;

beforeAll(async () => {
  db = getTestDb();
  await withOwnerClient(async (client) => {
    const user = await client.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
      `link-research-${Date.now()}@test.invalid`,
    ]);
    userId = Number(user.rows[0].id);
    const chat = await client.query(
      "INSERT INTO conversation (user_id, title, message_count) VALUES ($1, 'link', 2) RETURNING id",
      [userId],
    );
    conversationId = chat.rows[0].id;
    await client.query(
      `INSERT INTO chat_message (conversation_id, seq, role, kind, content)
       VALUES ($1, 1, 'user', 'text', 'link'), ($1, 2, 'assistant', 'notice', 'Bakıyorum.')`,
      [conversationId],
    );
  });
});

afterAll(async () => {
  await withOwnerClient((client) => client.query("DELETE FROM app_user WHERE id = $1", [userId]));
});

describe("link araştırması kuyruğu (karar 0355)", () => {
  it("okunamayan sayfada adresteki addan tek koşu açılır", async () => {
    await ensureLinkResearch(db, { userId, conversationId, messages }, env);
    await ensureLinkResearch(db, { userId, conversationId, messages }, env);
    const rows = await withOwnerClient(
      async (client) =>
        (
          await client.query(
            "SELECT assistant_seq, question, plan FROM research_run WHERE conversation_id = $1",
            [conversationId],
          )
        ).rows,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].assistant_seq).toBe(2);
    expect(rows[0].question).toMatch(/omuz/i);
    // Karar 0356: benzeri istenmediyse ürünün kendisi araştırılır.
    expect(rows[0].plan.decided.focus).toBe("evidence");
  });
});
