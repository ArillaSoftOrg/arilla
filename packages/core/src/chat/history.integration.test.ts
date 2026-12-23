/**
 * Karar 0284, 0285 - sohbet gecmisi listesi - gercek yerel Postgres, model yok.
 * Yalniz sahibin sohbetleri, arama, sayfa/toplam, kategori ve temsili gorsel turetimi.
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { categoryGroupOfPath, listChatHistory } from "./history.ts";
import { createConversation } from "./service.ts";

process.env.CHAT_TURNS_PER_HOUR = "500";

const run = `hi${Date.now().toString(36)}`;
let db: Database;
let owner = 0;
let other = 0;
const conv: Record<string, string> = {};
const products: number[] = [];
let attachmentId = "";
let merchantId = 0;

async function chat(userId: number, text: string): Promise<string> {
  const result = await createConversation(db, { userId, message: text });
  if (result.status !== "created") throw new Error(result.status);
  return result.conversationId;
}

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
  for (const text of [
    "kırmızı çanta",
    "siyah bot",
    "mavi 100% pamuk gömlek",
    "kulaklık",
    "koltuk",
    "parfüm",
    "boş araştırma",
    "fotoğraflı",
    "niyet kategorisi",
    "yayında olmayan",
  ]) {
    conv[text] = await chat(owner, text);
  }
  conv.other = await chat(other, "başkasının moda sohbeti");

  await withOwnerClient(async (client) => {
    const cat = async (path: string) =>
      Number((await client.query("SELECT id FROM category WHERE path = $1", [path])).rows[0].id);
    const bag = await cat("moda/canta");
    const elec = await cat("elektronik");
    const sofa = await cat("ev-yasam/mobilya");
    const perfume = await cat("saglik-kozmetik/kozmetik/parfum");
    const merchant = await client.query(
      `INSERT INTO merchant (slug, name, domain, source_type)
       VALUES ($1, $1, $2, 'xml_feed') RETURNING id`,
      [`hist-${run}`, `hist-${run}.test`],
    );
    merchantId = Number(merchant.rows[0].id);
    async function product(
      name: string,
      categoryId: number,
      image: string | null,
      state = "published",
    ): Promise<number> {
      const row = await client.query(
        `INSERT INTO product (slug, title, category_id, primary_image_url, publication_state,
                              source_merchant_id, source_external_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [
          `${run}-${name}`,
          name,
          categoryId,
          image,
          state,
          state === "published" ? null : merchantId,
          state === "published" ? null : name,
        ],
      );
      const id = Number(row.rows[0].id);
      products.push(id);
      return id;
    }
    const bag1 = await product("bag1", bag, null); // gorselsiz: atlanir
    const bag2 = await product("bag2", bag, "https://img.test/bag2.jpg");
    const bag3 = await product("bag3", bag, "https://img.test/bag3.jpg");
    const phone = await product("phone", elec, "https://img.test/phone.jpg");
    const couch = await product("couch", sofa, "https://img.test/couch.jpg");
    const scent = await product("scent", perfume, "https://img.test/scent.jpg");
    const hidden = await product("hidden", bag, "https://img.test/hidden.jpg", "draft");

    async function snapshot(conversationId: string, ids: number[], state = "ready") {
      const turn = await client.query(
        `INSERT INTO chat_turn (conversation_id, user_message_seq) VALUES ($1, 1) RETURNING id`,
        [conversationId],
      );
      await client.query(
        `INSERT INTO chat_turn_result (turn_id, view_key, state, computed_by_epoch, items, total,
                                       outcome, completed_at)
         VALUES ($1, 'secilen:1', $2, 0, $3::jsonb, $4, 'ok', now())`,
        [
          turn.rows[0].id,
          state,
          JSON.stringify(ids.map((productId, rank) => ({ productId, rank: rank + 1 }))),
          ids.length,
        ],
      );
    }
    // Cogunluk (3 canta, 1 elektronik) -> moda; ilk GORSELI OLAN urun (bag2).
    await snapshot(conv["kırmızı çanta"] as string, [bag1, bag2, phone, bag3]);
    await snapshot(conv["siyah bot"] as string, [bag3]);
    await snapshot(conv.kulaklık as string, [phone]);
    await snapshot(conv.koltuk as string, [couch]);
    await snapshot(conv["parfüm"] as string, [scent]);
    await snapshot(conv["yayında olmayan"] as string, [hidden]);
    await snapshot(conv["mavi 100% pamuk gömlek"] as string, [bag2], "computing");
    await snapshot(conv.other as string, [bag2]);

    const att = await client.query(
      `INSERT INTO chat_attachment (conversation_id, user_id, mime_type, data, width, height, sha256)
       VALUES ($1, $2, 'image/png', '\\x89504e47'::bytea, 8, 8, repeat('a', 64)) RETURNING id`,
      [conv["fotoğraflı"], owner],
    );
    attachmentId = att.rows[0].id;
    // Sonuc anlik goruntusu olmayan eski sohbet: niyetteki kategori slug'i.
    await client.query(`UPDATE conversation SET current_search_intent = $2::jsonb WHERE id = $1`, [
      conv["niyet kategorisi"],
      JSON.stringify({ query: "x", category: "moda" }),
    ]);
    // Eski sohbetler: son mesaj zamani dagilimi.
    await client.query(
      `UPDATE conversation SET last_message_at = now() - interval '3 days' WHERE id = $1`,
      [conv["boş araştırma"]],
    );
  });
});

afterAll(async () => {
  await withOwnerClient(async (client) => {
    await client.query("DELETE FROM api_usage WHERE user_id = ANY($1)", [[owner, other]]);
    await client.query("DELETE FROM app_user WHERE id = ANY($1)", [[owner, other]]);
    await client.query("DELETE FROM product WHERE id = ANY($1)", [products]);
    await client.query("DELETE FROM merchant WHERE id = $1", [merchantId]);
  });
});

const byTitle = <T extends { title: string }>(items: T[], title: string) =>
  items.find((i) => i.title === title);

describe("listChatHistory", () => {
  it("yalniz sahibin sohbetlerini doner; baskasinin sohbeti sizmaz; toplam dogru", async () => {
    const page = await listChatHistory(db, owner, { limit: 50 });
    expect(page.total).toBe(10);
    expect(page.items).toHaveLength(10);
    expect(JSON.stringify(page)).not.toContain("başkasının");
    const mine = await listChatHistory(db, other);
    expect(mine.items.map((i) => i.title)).toEqual(["başkasının moda sohbeti"]);
  });

  it("basliga gore arar; LIKE ozel karakterleri literal sayilir", async () => {
    expect((await listChatHistory(db, owner, { q: "BOT" })).items.map((i) => i.title)).toEqual([
      "siyah bot",
    ]);
    expect((await listChatHistory(db, owner, { q: "100%" })).items).toHaveLength(1);
    expect((await listChatHistory(db, owner, { q: "%" })).items).toHaveLength(1);
    expect((await listChatHistory(db, owner, { q: "yok-boyle-bir-sey" })).items).toEqual([]);
  });

  it("sayfa ve toplam sayfa: tum sohbetleri tekrarsiz dolasir; asiri sayfa sonuncuya duser", async () => {
    const p1 = await listChatHistory(db, owner, { limit: 4, page: 1 });
    const p2 = await listChatHistory(db, owner, { limit: 4, page: 2 });
    const p3 = await listChatHistory(db, owner, { limit: 4, page: 3 });
    expect([p1.pageCount, p2.pageCount, p3.pageCount]).toEqual([3, 3, 3]);
    expect([p1.items.length, p2.items.length, p3.items.length]).toEqual([4, 4, 2]);
    const ids = [...p1.items, ...p2.items, ...p3.items].map((i) => i.id);
    expect(new Set(ids).size).toBe(10);
    const beyond = await listChatHistory(db, owner, { limit: 4, page: 99 });
    expect(beyond.page).toBe(3);
    expect(beyond.items).toHaveLength(2);
  });

  it("kategori: cogunluk, gorselsiz/yayinda olmayan urun atlanir, niyet slug'i yedek, yoksa diger", async () => {
    const page = await listChatHistory(db, owner, { limit: 50 });
    const bag = byTitle(page.items, "kırmızı çanta");
    expect(bag?.category).toBe("moda");
    expect(bag?.imageUrl).toBe("https://img.test/bag2.jpg");
    expect(byTitle(page.items, "kulaklık")?.category).toBe("elektronik");
    expect(byTitle(page.items, "koltuk")?.category).toBe("mobilya");
    expect(byTitle(page.items, "parfüm")?.category).toBe("parfum");
    // Eski sohbet: anlik goruntu yok, niyet kategorisi `moda`, gorsel yok.
    const legacy = byTitle(page.items, "niyet kategorisi");
    expect(legacy?.category).toBe("moda");
    expect(legacy?.imageUrl).toBeNull();
    const none = byTitle(page.items, "boş araştırma");
    expect(none?.category).toBe("diger");
    expect(none?.imageUrl).toBeNull();
    // Yayinda olmayan urunun gorseli ve kategorisi kullanilmaz.
    const hidden = byTitle(page.items, "yayında olmayan");
    expect(hidden?.imageUrl).toBeNull();
    expect(hidden?.category).toBe("diger");
    // Hazir olmayan (computing) anlik goruntu sayilmaz.
    expect(byTitle(page.items, "mavi 100% pamuk gömlek")?.imageUrl).toBeNull();
  });

  it("fotografli sohbette arama gorseli (yalniz sahibe servis edilen yol) kullanilir", async () => {
    const page = await listChatHistory(db, owner, { limit: 50 });
    expect(byTitle(page.items, "fotoğraflı")?.imageUrl).toBe(`/sohbet/gorsel/${attachmentId}`);
    // Baska kullanicinin listesinde bu ek hicbir sekilde gorunmez.
    expect(JSON.stringify(await listChatHistory(db, other))).not.toContain(attachmentId);
  });

  it("kategori suzgeci yuklenen sayfayi degil tum gecmisi kapsar; sayfalama suzgecle calisir", async () => {
    const moda = await listChatHistory(db, owner, { category: "moda", limit: 1, page: 1 });
    // kirmizi canta, siyah bot, niyet kategorisi (yedek): 3 sohbet, her sayfada 1.
    expect(moda.total).toBe(3);
    expect(moda.pageCount).toBe(3);
    const seen = new Set<string>();
    for (const page of [1, 2, 3]) {
      const r = await listChatHistory(db, owner, { category: "moda", limit: 1, page });
      expect(r.items[0]?.category).toBe("moda");
      seen.add(r.items[0]?.id as string);
    }
    expect(seen.size).toBe(3);
    const diger = await listChatHistory(db, owner, { category: "diger", limit: 50 });
    expect(diger.items.map((i) => i.title).sort()).toEqual(
      ["boş araştırma", "fotoğraflı", "mavi 100% pamuk gömlek", "yayında olmayan"].sort(),
    );
    // Gecersiz kategori degeri suzgec sayilmaz.
    expect((await listChatHistory(db, owner, { category: "x'; --", limit: 50 })).total).toBe(10);
    // Arama + kategori birlikte.
    expect((await listChatHistory(db, owner, { category: "moda", q: "bot" })).total).toBe(1);
  });
});

describe("kategori seridi (dinamik)", () => {
  it("yalniz sohbeti olan kategoriler, sabit sirada; bos kategori ve ev-yasam yok", async () => {
    const page = await listChatHistory(db, owner, { limit: 50 });
    // Tohum: moda, elektronik, mobilya, parfum + niyet yedegi moda + sonuçsuz sohbetler (diger).
    expect(page.categories).toEqual(["moda", "elektronik", "mobilya", "parfum", "diger"]);
    expect(page.categories).not.toContain("ev-yasam");
  });

  it("arama, kategori ve sayfa seridi degistirmez (tum gecmisten hesaplanir)", async () => {
    const base = (await listChatHistory(db, owner)).categories;
    for (const query of [
      { q: "bot" },
      { category: "elektronik" },
      { page: 2, limit: 3 },
      { q: "yok-boyle-bir-sey" },
      { category: "parfum", q: "yok-boyle-bir-sey", page: 5 },
    ]) {
      expect((await listChatHistory(db, owner, query)).categories).toEqual(base);
    }
  });

  it("baska kullanicinin kategorileri sizmaz; sohbeti olmayan kullanicida serit bos", async () => {
    expect((await listChatHistory(db, other)).categories).toEqual(["moda"]);
    expect((await listChatHistory(db, 2_000_000_000)).categories).toEqual([]);
  });

  it("yeni arastirma ilgili kategoriyi gorunur yapar; diger yalniz o sohbet varsa", async () => {
    const solo = await withOwnerClient(async (client) => {
      const r = await client.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
        `hist-c-${run}@test.invalid`,
      ]);
      return Number(r.rows[0].id);
    });
    try {
      expect((await listChatHistory(db, solo)).categories).toEqual([]);
      const id = await chat(solo, "tencere seti");
      // Sonucsuz sohbet: yalniz diger.
      expect((await listChatHistory(db, solo)).categories).toEqual(["diger"]);
      await withOwnerClient(async (client) => {
        await client.query(
          `UPDATE conversation SET current_search_intent = $2::jsonb WHERE id = $1`,
          [id, JSON.stringify({ query: "x", category: "ev-yasam" })],
        );
      });
      // Niyet kategorisi ev-yasam: diger kalkar, ev-yasam gorunur.
      expect((await listChatHistory(db, solo)).categories).toEqual(["ev-yasam"]);
      await chat(solo, "kırmızı ceket");
      expect((await listChatHistory(db, solo)).categories).toEqual(["ev-yasam", "diger"]);
    } finally {
      await withOwnerClient(async (client) => {
        await client.query("DELETE FROM api_usage WHERE user_id = $1", [solo]);
        await client.query("DELETE FROM app_user WHERE id = $1", [solo]);
      });
    }
  });
});

describe("categoryGroupOfPath", () => {
  it("kok yola gore gruplar", () => {
    expect(categoryGroupOfPath("moda/canta")).toBe("moda");
    expect(categoryGroupOfPath("elektronik")).toBe("elektronik");
    expect(categoryGroupOfPath("ev-yasam/mobilya/koltuk")).toBe("mobilya");
    expect(categoryGroupOfPath("ev-yasam/mutfak")).toBe("ev-yasam");
    expect(categoryGroupOfPath("saglik-kozmetik/kozmetik/parfum")).toBe("parfum");
    expect(categoryGroupOfPath("oto-bahce")).toBeNull();
    expect(categoryGroupOfPath(null)).toBeNull();
  });
});
