/** Karar 0350 - sohbet adlandirma ve silme - gercek yerel Postgres, model yok. */
import type { Database } from "@arilla/db";
import { beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { listChatHistory } from "./history.ts";
import { deleteConversation, renameConversation } from "./manage.ts";
import { createConversation } from "./service.ts";
import { createShareLink } from "./share.ts";
import { ensureTurn } from "./turn-store.ts";

process.env.CHAT_TURNS_PER_HOUR = "500";

const run = `mg${Date.now().toString(36)}`;
let db: Database;
let owner = 0;
let other = 0;

async function user(name: string): Promise<number> {
  return withOwnerClient(async (client) => {
    const result = await client.query(
      "INSERT INTO app_user (email, display_name) VALUES ($1, 'Test') RETURNING id",
      [`${name}-${run}@example.test`],
    );
    return Number(result.rows[0].id);
  });
}

async function chat(userId: number, text: string): Promise<string> {
  const result = await createConversation(db, { userId, message: text });
  if (result.status !== "created") throw new Error(result.status);
  return result.conversationId;
}

beforeAll(async () => {
  db = getTestDb();
  owner = await user("sahip");
  other = await user("diger");
});

describe("sohbet yonetimi", () => {
  it("sahibi yeniden adlandirir; bosluk temizlenir ve sira degismez", async () => {
    const first = await chat(owner, "ilk sohbet");
    await chat(owner, "ikinci sohbet");
    expect(
      await renameConversation(db, {
        userId: owner,
        conversationId: first,
        title: "  Kışlık \n mont  ",
      }),
    ).toBe("renamed");
    const items = (await listChatHistory(db, owner)).items;
    expect(items.map((item) => item.title)).toEqual(["ikinci sohbet", "Kışlık mont"]);
  });

  it("bos baslik reddedilir", async () => {
    const id = await chat(owner, "kalacak");
    expect(await renameConversation(db, { userId: owner, conversationId: id, title: "  " })).toBe(
      "invalid_title",
    );
  });

  it("baskasi adlandiramaz ve silemez", async () => {
    const id = await chat(owner, "ozel sohbet");
    expect(await renameConversation(db, { userId: other, conversationId: id, title: "x" })).toBe(
      "not_found",
    );
    expect(await deleteConversation(db, { userId: other, conversationId: id })).toBe(false);
    expect((await listChatHistory(db, owner)).items.some((item) => item.id === id)).toBe(true);
  });

  it("sahibi siler; listeden gider", async () => {
    const id = await chat(owner, "silinecek");
    expect(await deleteConversation(db, { userId: owner, conversationId: id })).toBe(true);
    expect(await deleteConversation(db, { userId: owner, conversationId: id })).toBe(false);
    expect((await listChatHistory(db, owner)).items.some((item) => item.id === id)).toBe(false);
  });
});

/** Karar 0366: web ve mobil silmenin veri bütünlüğü güvencesi. */
describe("sohbet silme: bagli veriler", () => {
  const CHILD_COUNTS = `
    SELECT (SELECT count(*) FROM chat_message WHERE conversation_id = $1)::int AS message,
           (SELECT count(*) FROM chat_attachment WHERE conversation_id = $1)::int AS attachment,
           (SELECT count(*) FROM chat_turn WHERE conversation_id = $1)::int AS turn,
           (SELECT count(*) FROM research_run WHERE conversation_id = $1)::int AS research,
           (SELECT count(*) FROM research_event e JOIN research_run r ON r.id = e.run_id
             WHERE r.conversation_id = $1)::int AS research_event,
           (SELECT count(*) FROM conversation_share WHERE conversation_id = $1)::int AS share`;

  const counts = (id: string) =>
    withOwnerClient(async (client) => (await client.query(CHILD_COUNTS, [id])).rows[0]);

  async function fullChat(userId: number): Promise<string> {
    const id = await chat(userId, "fotografli sohbet");
    await ensureTurn(db, id, 1);
    await createShareLink(db, { userId, conversationId: id });
    await withOwnerClient(async (client) => {
      await client.query(
        `INSERT INTO chat_attachment (conversation_id, user_id, mime_type, data, width, height, sha256)
         VALUES ($1, $2, 'image/png', '\\x01'::bytea, 1, 1, repeat('a', 64))`,
        [id, userId],
      );
      const research = await client.query(
        `INSERT INTO research_run (conversation_id, user_id, user_message_seq, assistant_seq, question)
         VALUES ($1, $2, 1, 2, 'soru') RETURNING id`,
        [id, userId],
      );
      await client.query(
        "INSERT INTO research_event (run_id, event_seq, kind) VALUES ($1, 1, 'step')",
        [research.rows[0].id],
      );
    });
    return id;
  }

  it("fotograf, tur, arastirma ve paylasim birlikte gider; diger sohbet kalir", async () => {
    const gone = await fullChat(owner);
    const kept = await fullChat(owner);
    const before = await counts(kept);
    for (const value of Object.values(await counts(gone))) expect(value).toBeGreaterThan(0);

    expect(await deleteConversation(db, { userId: other, conversationId: gone })).toBe(false);
    expect((await counts(gone)).attachment).toBe(1);

    expect(await deleteConversation(db, { userId: owner, conversationId: gone })).toBe(true);
    for (const value of Object.values(await counts(gone))) expect(value).toBe(0);
    expect(await counts(kept)).toEqual(before);
  });

  it("conversation'a (dolayli) bagli her yabanci anahtar ON DELETE CASCADE'dir", async () => {
    const rows = await withOwnerClient(
      async (client) =>
        (
          await client.query(`
            WITH RECURSIVE tree(oid) AS (
              SELECT 'conversation'::regclass::oid
              UNION
              SELECT c.conrelid FROM pg_constraint c JOIN tree t ON c.confrelid = t.oid
               WHERE c.contype = 'f')
            SELECT c.conrelid::regclass::text AS child, c.confdeltype AS rule
              FROM pg_constraint c JOIN tree t ON c.confrelid = t.oid
             WHERE c.contype = 'f'`)
        ).rows as { child: string; rule: string }[],
    );
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.filter((row) => row.rule !== "c")).toEqual([]);
  });

  it("UUID olmayan kimlik hata vermeden bulunamadi sayilir", async () => {
    expect(await deleteConversation(db, { userId: owner, conversationId: "1 OR 1=1" })).toBe(false);
    expect(await deleteConversation(db, { userId: owner, conversationId: "" })).toBe(false);
  });
});
