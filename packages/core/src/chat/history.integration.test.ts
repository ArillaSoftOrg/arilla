/**
 * Karar 0284 - sohbet gecmisi listesi - gercek yerel Postgres, model yok.
 * Yalniz sahibin sohbetleri, en yeni once, arama ve keyset sayfalama.
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { listChatHistory } from "./history.ts";
import { createConversation } from "./service.ts";

process.env.CHAT_TURNS_PER_HOUR = "500";

const run = `hi${Date.now().toString(36)}`;
let db: Database;
let owner = 0;
let other = 0;

beforeAll(async () => {
  db = getTestDb();
  await withOwnerClient(async (client) => {
    const a = await client.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
      `hist-a-${run}@test.invalid`,
    ]);
    const b = await client.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
      `hist-b-${run}@test.invalid`,
    ]);
    owner = Number(a.rows[0].id);
    other = Number(b.rows[0].id);
  });
  for (const text of ["kırmızı çanta", "siyah bot", "mavi 100% pamuk gömlek", "beyaz sneaker"]) {
    const result = await createConversation(db, { userId: owner, message: text });
    if (result.status !== "created") throw new Error(result.status);
  }
  await createConversation(db, { userId: other, message: "başkasının özel sohbeti" });
});

afterAll(async () => {
  await withOwnerClient(async (client) => {
    await client.query("DELETE FROM api_usage WHERE user_id = ANY($1)", [[owner, other]]);
    await client.query("DELETE FROM app_user WHERE id = ANY($1)", [[owner, other]]);
  });
});

describe("listChatHistory", () => {
  it("yalniz sahibin sohbetlerini en yeni once doner; baskasinin sohbeti sizmaz", async () => {
    const page = await listChatHistory(db, owner);
    expect(page.items.map((i) => i.title)).toEqual([
      "beyaz sneaker",
      "mavi 100% pamuk gömlek",
      "siyah bot",
      "kırmızı çanta",
    ]);
    expect(JSON.stringify(page)).not.toContain("başkasının");
    expect(page.nextCursor).toBeNull();
  });

  it("basliga gore arar; LIKE ozel karakterleri literal sayilir", async () => {
    expect((await listChatHistory(db, owner, { q: "BOT" })).items.map((i) => i.title)).toEqual([
      "siyah bot",
    ]);
    expect((await listChatHistory(db, owner, { q: "100%" })).items).toHaveLength(1);
    expect((await listChatHistory(db, owner, { q: "%" })).items).toHaveLength(1);
    expect((await listChatHistory(db, owner, { q: "yok-boyle-bir-sey" })).items).toEqual([]);
  });

  it("keyset sayfalama tum sohbetleri tekrarsiz dolasir", async () => {
    const first = await listChatHistory(db, owner, { limit: 3 });
    expect(first.items).toHaveLength(3);
    expect(first.nextCursor).not.toBeNull();
    const second = await listChatHistory(db, owner, { limit: 3, cursor: first.nextCursor });
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    const ids = [...first.items, ...second.items].map((i) => i.id);
    expect(new Set(ids).size).toBe(4);
  });

  it("bozuk imlec yok sayilir (ilk sayfa)", async () => {
    const page = await listChatHistory(db, owner, { cursor: "bozuk|imlec" });
    expect(page.items).toHaveLength(4);
  });
});
