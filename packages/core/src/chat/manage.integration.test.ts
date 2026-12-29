/** Karar 0350 - sohbet adlandirma ve silme - gercek yerel Postgres, model yok. */
import type { Database } from "@arilla/db";
import { beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { listChatHistory } from "./history.ts";
import { deleteConversation, renameConversation } from "./manage.ts";
import { createConversation } from "./service.ts";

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
