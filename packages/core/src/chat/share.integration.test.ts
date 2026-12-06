/**
 * Karar 0256 - sohbet paylasim baglantisi - gercek yerel Postgres, model yok.
 * Sahiplik, idempotans, iptal, gorsel/oy sizintisi, gunluk tavan ve CASCADE.
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { createConversation } from "./service.ts";
import {
  createShareLink,
  getActiveShareToken,
  loadSharedConversation,
  revokeShareLink,
  SHARE_CREATES_PER_DAY,
} from "./share.ts";

process.env.CHAT_TURNS_PER_HOUR = "500";

const run = `sh${Date.now().toString(36)}`;
let db: Database;
let owner = 0;
let other = 0;
let heavy = 0;
const created: string[] = [];

async function newConversation(text = "kırmızı çanta", userId = owner): Promise<string> {
  const result = await createConversation(db, { userId, message: text });
  if (result.status !== "created") throw new Error(`create failed: ${result.status}`);
  created.push(result.conversationId);
  return result.conversationId;
}

beforeAll(async () => {
  db = getTestDb();
  await withOwnerClient(async (client) => {
    const a = await client.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
      `share-a-${run}@test.invalid`,
    ]);
    const b = await client.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
      `share-b-${run}@test.invalid`,
    ]);
    const c = await client.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
      `share-c-${run}@test.invalid`,
    ]);
    owner = Number(a.rows[0].id);
    other = Number(b.rows[0].id);
    heavy = Number(c.rows[0].id);
  });
});

afterAll(async () => {
  await withOwnerClient(async (client) => {
    await client.query("DELETE FROM api_usage WHERE user_id = ANY($1)", [[owner, other, heavy]]);
    await client.query("DELETE FROM app_user WHERE id = ANY($1)", [[owner, other, heavy]]);
  });
});

describe("createShareLink", () => {
  it("sahibi icin baglanti uretir; ikinci cagri AYNI baglantiyi doner", async () => {
    const id = await newConversation();
    const first = await createShareLink(db, { userId: owner, conversationId: id });
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    expect(first.created).toBe(true);
    expect(first.token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const second = await createShareLink(db, { userId: owner, conversationId: id });
    expect(second).toEqual({ status: "ok", token: first.token, created: false });
    expect(await getActiveShareToken(db, { userId: owner, conversationId: id })).toBe(first.token);
  });

  it("baskasinin ya da olmayan sohbet icin baglanti uretmez", async () => {
    const id = await newConversation();
    expect(await createShareLink(db, { userId: other, conversationId: id })).toEqual({
      status: "not_found",
    });
    expect(
      await createShareLink(db, {
        userId: owner,
        conversationId: "00000000-0000-4000-8000-000000000000",
      }),
    ).toEqual({ status: "not_found" });
    expect(await getActiveShareToken(db, { userId: other, conversationId: id })).toBeNull();
  });

  it("24 saatte kullanici basina tavan asilinca rate_limited doner", async () => {
    const ids: string[] = [];
    for (let i = 0; i < SHARE_CREATES_PER_DAY + 1; i += 1) {
      ids.push(await newConversation(`ürün ${i}`, heavy));
    }
    const results = [];
    for (const id of ids) {
      results.push((await createShareLink(db, { userId: heavy, conversationId: id })).status);
    }
    expect(results.filter((status) => status === "ok")).toHaveLength(SHARE_CREATES_PER_DAY);
    expect(results.at(-1)).toBe("rate_limited");
  });
});

describe("loadSharedConversation / revokeShareLink", () => {
  it("baglanti ile mesajlar okunur; sahip kimligi ve gorsel alanlari donmez", async () => {
    const id = await newConversation("deri ceket");
    const link = await createShareLink(db, { userId: owner, conversationId: id });
    if (link.status !== "ok") throw new Error(link.status);
    const view = await loadSharedConversation(db, link.token);
    expect(view).not.toBeNull();
    expect(view?.messages[0]).toMatchObject({ role: "user", content: "deri ceket" });
    const json = JSON.stringify(view);
    for (const forbidden of ["attachmentId", "imageSummary", "userId", "user_id", "email"]) {
      expect(json).not.toContain(forbidden);
    }
    expect(view?.awaitingReply).toBe(false);
    expect(view?.pendingQuestion).toBeNull();
  });

  it("gecersiz biçimli ya da bilinmeyen anahtar null doner", async () => {
    expect(await loadSharedConversation(db, "kisa")).toBeNull();
    expect(await loadSharedConversation(db, "A".repeat(22))).toBeNull();
  });

  it("iptal sonrasi 404; baskasi iptal edemez; yeniden olusturma yeni anahtar verir", async () => {
    const id = await newConversation();
    const link = await createShareLink(db, { userId: owner, conversationId: id });
    if (link.status !== "ok") throw new Error(link.status);
    expect(await revokeShareLink(db, { userId: other, conversationId: id })).toEqual({
      revoked: false,
    });
    expect(await loadSharedConversation(db, link.token)).not.toBeNull();
    expect(await revokeShareLink(db, { userId: owner, conversationId: id })).toEqual({
      revoked: true,
    });
    expect(await loadSharedConversation(db, link.token)).toBeNull();
    const again = await createShareLink(db, { userId: owner, conversationId: id });
    if (again.status !== "ok") throw new Error(again.status);
    expect(again.token).not.toBe(link.token);
    expect(again.created).toBe(true);
  });

  it("sohbet silinince baglanti da gider (CASCADE)", async () => {
    const id = await newConversation();
    const link = await createShareLink(db, { userId: owner, conversationId: id });
    if (link.status !== "ok") throw new Error(link.status);
    await withOwnerClient((client) => client.query("DELETE FROM conversation WHERE id = $1", [id]));
    expect(await loadSharedConversation(db, link.token)).toBeNull();
    const rows = await withOwnerClient((client) =>
      client.query("SELECT count(*)::int AS n FROM conversation_share WHERE token = $1", [
        link.token,
      ]),
    );
    expect(rows.rows[0].n).toBe(0);
  });
});
