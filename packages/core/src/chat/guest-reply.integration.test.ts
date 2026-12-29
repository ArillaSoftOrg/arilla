/**
 * Misafir aramasindan giris (karar 0343) — gercek Postgres. Sohbet, gorulen cevapla acilir;
 * ilk tur cevaplanmis sayilir (model cagrisi yok) ve ayni anahtar ikinci sohbet acmaz.
 */
import { randomUUID } from "node:crypto";
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteAccount } from "../account/delete-account.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { emptyIntent } from "./intent.ts";
import { createConversation, loadConversation } from "./service.ts";

let db: Database;
let userId: number;

beforeAll(async () => {
  db = getTestDb();
  userId = await withOwnerClient(async (client) => {
    const result = await client.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
      `guest-reply-${randomUUID().slice(0, 8)}@test.invalid`,
    ]);
    return Number(result.rows[0]?.id);
  });
});

afterAll(async () => {
  await deleteAccount(db, userId);
});

describe("createConversation guestReply", () => {
  it("mesaji ve gorulen cevabi birlikte yazar; yeniden istek ayni sohbeti doner", async () => {
    const input = {
      userId,
      message: "20 bin tl altı oyun bilgisayarı",
      requestKey: `guest-${randomUUID()}`,
      guestReply: {
        content: "İsteğine uygun seçenekleri buldum.",
        search: { query: "20 bin tl altı oyun bilgisayarı", steps: [] },
        intent: { ...emptyIntent("oyun bilgisayarı"), priceMax: 20_000 },
      },
    };
    const first = await createConversation(db, input);
    const second = await createConversation(db, input);
    if (first.status !== "created" || second.status !== "created") throw new Error("not created");
    expect(second.conversationId).toBe(first.conversationId);

    const view = await loadConversation(db, { userId, conversationId: first.conversationId });
    expect(view?.awaitingReply).toBe(false);
    expect(view?.currentIntent?.priceMax).toBe(20_000);
    expect(view?.messages).toHaveLength(2);
    expect(view?.messages[0]?.content).toBe(input.message);
    expect(view?.messages[1]).toMatchObject({
      role: "assistant",
      kind: "notice",
      guestSearch: input.guestReply.search,
    });
  });
});
