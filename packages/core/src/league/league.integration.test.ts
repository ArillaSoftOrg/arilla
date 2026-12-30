import { randomUUID } from "node:crypto";
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { deleteAccount } from "../account/delete-account.ts";
import { exportUserData } from "../account/export-user-data.ts";
import { removeSavedItem, saveItem } from "../account/saved-items.ts";
import { loadTurnSearch } from "../chat/snapshot.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { getLeagueOverview, markLeagueResultSeen } from "./overview.ts";
import {
  noteLeagueComparison,
  noteLeagueTurnResult,
  recordLeagueSource,
  syncLeague,
} from "./store.ts";
import { addDays, istanbulDay, weekStartOf } from "./week.ts";

const ENV = { LEAGUE_ENABLED: "on", LEAGUE_USERS: "*" };
const suffix = Date.now();
const users: number[] = [];
const products: number[] = [];
let db: Database;

async function newUser(tag: string): Promise<number> {
  return withOwnerClient(async (client) => {
    const row = await client.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
      `lig-${tag}-${suffix}@example.test`,
    ]);
    const id = Number(row.rows[0].id);
    users.push(id);
    return id;
  });
}

/** Gercek sohbet tablolarinda bir tur: kullanici mesaji, arama cevabi, hazir sonuc snapshot'i. */
async function turn(
  userId: number,
  query: string,
  items: number[],
  opts: { action?: boolean; delayMinutes?: number } = {},
): Promise<{ turnId: string; conversationId: string }> {
  const conversationId = randomUUID();
  return withOwnerClient(async (client) => {
    await client.query(
      "INSERT INTO conversation (id, user_id, title, message_count) VALUES ($1, $2, 'x', 2)",
      [conversationId, userId],
    );
    await client.query(
      `INSERT INTO chat_message (conversation_id, seq, role, kind, content, payload, created_at)
       VALUES ($1, 1, 'user', 'text', 'x', $2, now() - make_interval(mins => $3))`,
      [conversationId, opts.action ? { action: { kind: "sort" } } : null, opts.delayMinutes ?? 0],
    );
    await client.query(
      `INSERT INTO chat_message (conversation_id, seq, role, kind, content, payload)
       VALUES ($1, 2, 'assistant', 'search', 'x', $2)`,
      [conversationId, { intent: { query } }],
    );
    const created = await client.query(
      "INSERT INTO chat_turn (conversation_id, user_message_seq) VALUES ($1, 1) RETURNING id",
      [conversationId],
    );
    const turnId = String(created.rows[0].id);
    await client.query(
      `INSERT INTO chat_turn_result (turn_id, view_key, state, items, completed_at, computed_by_epoch, total, outcome)
       VALUES ($1, 'secilen:1', 'ready', $2, now(), 1, 1, 'ok')`,
      [turnId, JSON.stringify(items.map((productId) => ({ productId })))],
    );
    return { turnId, conversationId };
  });
}

async function events(userId: number) {
  const result = await db.execute<{
    kind: string;
    lp: number;
    slot: string | null;
    counted: boolean;
  }>(sql`SELECT kind, lp, slot, counted FROM league_event WHERE user_id = ${userId} ORDER BY id`);
  return result.rows;
}
const total = async (userId: number) =>
  (await events(userId)).reduce((sum, row) => sum + Number(row.lp), 0);

describe("lig - entegrasyon (gerçek Postgres)", () => {
  beforeAll(async () => {
    db = getTestDb();
    vi.stubEnv("LEAGUE_ENABLED", "on");
    vi.stubEnv("LEAGUE_USERS", "*");
    await withOwnerClient(async (client) => {
      for (let i = 0; i < 6; i++) {
        const row = await client.query(
          "INSERT INTO product (slug, title, min_price, offer_count) VALUES ($1, $2, 1000, 1) RETURNING id",
          [`lig-urun-${suffix}-${i}`, `Lig Test Ürünü ${i}`],
        );
        products.push(Number(row.rows[0].id));
      }
    });
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM saved_item WHERE user_id = ANY($1)", [users]);
      await client.query("DELETE FROM app_user WHERE id = ANY($1)", [users]);
      await client.query("DELETE FROM product WHERE id = ANY($1)", [products]);
    });
  });

  it("aynı gün: 5 + 2 + 3 LP, fazlası ve tekrarlar puan vermez", async () => {
    const userId = await newUser("gun");
    await syncLeague(db, userId, new Date(), ENV);
    const first = await turn(userId, "kablosuz kulaklık", [products[0] as number]);
    await noteLeagueTurnResult(db, first.turnId);
    await noteLeagueTurnResult(db, first.turnId);
    expect(await total(userId)).toBe(5);

    await noteLeagueTurnResult(
      db,
      (await turn(userId, "Kablosuz kulaklik!", [products[0] as number])).turnId,
    );
    expect(await total(userId)).toBe(5);

    await noteLeagueTurnResult(
      db,
      (await turn(userId, "kadın kaban", [products[1] as number])).turnId,
    );
    expect(await total(userId)).toBe(7);
    await noteLeagueTurnResult(
      db,
      (await turn(userId, "erkek bot", [products[2] as number])).turnId,
    );
    expect(await total(userId)).toBe(7);

    // Sonuçta olmayan ürün doğrulanmaz; sonuçtaki ürün 3 LP; ortak hak tektir.
    await saveItem(db, { userId, productId: products[5] as number });
    expect(await total(userId)).toBe(7);
    await saveItem(db, { userId, productId: products[0] as number });
    expect(await total(userId)).toBe(10);
    await removeSavedItem(db, { userId, productId: products[0] as number });
    await saveItem(db, { userId, productId: products[0] as number });
    await saveItem(db, { userId, productId: products[1] as number });
    expect(await total(userId)).toBe(10);
    expect((await events(userId)).filter((e) => e.kind === "save" && e.lp > 0)).toHaveLength(1);

    const overview = await getLeagueOverview(db, userId, new Date(), ENV);
    expect(overview).toMatchObject({ lp: 10, activeDays: 1, league: { name: "İlk Adım" } });
    expect(overview?.status.note).toContain("Bugünkü 10 LP");
  });

  it("filtre turu, sonradan açılan eski tur ve ürünsüz sonuç puan vermez", async () => {
    const userId = await newUser("red");
    await syncLeague(db, userId, new Date(), ENV);
    for (const t of [
      await turn(userId, "mont", [products[0] as number], { action: true }),
      await turn(userId, "ceket", [products[0] as number], { delayMinutes: 60 }),
      await turn(userId, "gömlek", []),
    ]) {
      await noteLeagueTurnResult(db, t.turnId);
    }
    await syncLeague(db, userId, new Date(), ENV);
    expect(await events(userId)).toHaveLength(0);
  });

  it("paralel istekler günlük sınırı aşamaz", async () => {
    const userId = await newUser("paralel");
    await syncLeague(db, userId, new Date(), ENV);
    const turns = [];
    for (const query of ["saat", "kamera", "ütü", "halı", "lamba", "masa"]) {
      turns.push(await turn(userId, query, [products[0] as number]));
    }
    await Promise.all(turns.map((t) => noteLeagueTurnResult(db, t.turnId)));
    expect(await total(userId)).toBe(7);
  });

  it("kaçan kayıt Hesabım okunurken telafi edilir", async () => {
    const userId = await newUser("telafi");
    await syncLeague(db, userId, new Date(), ENV);
    await turn(userId, "tost makinesi", [products[3] as number]);
    const overview = await getLeagueOverview(db, userId, new Date(Date.now() + 6 * 60_000), ENV);
    expect(overview?.lp).toBe(5);
    expect((await getLeagueOverview(db, userId, new Date(Date.now() + 6 * 60_000), ENV))?.lp).toBe(
      5,
    );
  });

  it("puan yazımı düşen karşılaştırma kalıcı kaynaktan telafi edilir, bir kez", async () => {
    const userId = await newUser("karsilastirma");
    await syncLeague(db, userId, new Date(), ENV);
    const [a, b] = [products[0] as number, products[1] as number];
    const t = await turn(userId, "lamba sehpa", [a, b]);
    await noteLeagueTurnResult(db, t.turnId, ENV);
    // Kanca hiç çalışmamış gibi: yalnız kaynak satırı var.
    await db.execute(sql`
      INSERT INTO league_comparison (user_id, product_ids, day)
      VALUES (${userId}, ARRAY[${Math.min(a, b)}, ${Math.max(a, b)}]::bigint[], ${istanbulDay()}::date)`);
    const later = new Date(Date.now() + 6 * 60_000);
    expect((await getLeagueOverview(db, userId, later, ENV))?.lp).toBe(8);
    await noteLeagueComparison(db, { userId, productIds: [a, b] }, ENV);
    expect((await events(userId)).filter((e) => e.kind === "compare")).toHaveLength(1);
  });

  it("gerçek sohbet sonuç yolu (snapshot tamamlanınca) puanı kendisi yazar", async () => {
    const userId = await newUser("yol");
    await syncLeague(db, userId, new Date(), ENV);
    const { conversationId, turnId } = await turn(userId, "x", []);
    await db.execute(sql`DELETE FROM chat_turn_result WHERE turn_id = ${turnId}::uuid`);
    const seeded = await db.execute<{ title: string }>(
      sql`SELECT title FROM product WHERE slug NOT LIKE 'lig-%' ORDER BY id LIMIT 1`,
    );
    const loaded = await loadTurnSearch(db, {
      conversationId,
      assistantSeq: 2,
      tab: "secilen",
      intent: {
        query: seeded.rows[0]?.title ?? "",
        category: null,
        brand: null,
        excludeBrands: [],
        colors: [],
        size: null,
        priceMin: null,
        priceMax: null,
        attributes: {},
        sort: null,
      },
    });
    expect(loaded.result.outcome.items.length).toBeGreaterThan(0);
    expect(await total(userId)).toBe(5);
  });

  it("haftalar: yükselme, üç boş hafta, tekrar kapanış, geç gelen kayıt, kapalı hafta", async () => {
    const userId = await newUser("hafta");
    const thisWeek = weekStartOf(istanbulDay());
    const noon = (day: string) => new Date(`${day}T09:00:00Z`);
    const week = (offset: number) => addDays(thisWeek, offset * 7);
    await syncLeague(db, userId, noon(week(-8)), ENV);

    let n = 0;
    const research = async (day: string, lpDays: number, query = `ürün ${n++}`) => {
      for (let i = 0; i < lpDays; i++) {
        await recordLeagueSource(db, {
          kind: "research",
          userId,
          sourceKey: `test:${n++}`,
          occurredAt: noon(addDays(day, i)),
          productIds: [products[0] as number],
          intent: { query },
        });
      }
    };
    // Dört hafta art arda 6 gün: İlk Adım → Uzman.
    for (const offset of [-8, -7, -6, -5]) await research(week(offset), 7);
    // Yedişer gün x 5 LP = 35: Kaşif eşiği 40 olduğundan 4. haftada yükselmez.
    let member = await syncLeague(db, userId, noon(week(-4)), ENV);
    expect(member.league).toBe(3);
    // Üç boş hafta: hafta başına en fazla bir düşüş.
    member = await syncLeague(db, userId, noon(week(-1)), ENV);
    expect(member).toMatchObject({ league: 0, bestLeague: 3 });
    const again = await syncLeague(db, userId, noon(week(-1)), ENV);
    expect(again.league).toBe(0);
    const revisions = async () =>
      (
        await db.execute<{ r: string }>(
          sql`SELECT coalesce(sum(revision - 1), 0) AS r FROM league_week WHERE user_id = ${userId}`,
        )
      ).rows[0]?.r;
    expect(Number(await revisions())).toBe(0);
    const badges = await db.execute(sql`SELECT league FROM league_badge WHERE user_id = ${userId}`);
    expect(badges.rows).toHaveLength(4);

    // Kapalı hafta: o haftada düşüş yok.
    const exempt = { ...ENV, LEAGUE_EXEMPT_WEEKS: `${week(-4)},${week(-3)},${week(-2)}` };
    member = await syncLeague(db, userId, noon(week(-1)), exempt);
    expect(member.league).toBe(3);

    // Geç gelen kayıt geçmiş haftayı yeniden hesaplar, rozet çoğalmaz.
    await research(week(-4), 3);
    member = await syncLeague(db, userId, noon(week(-1)), ENV);
    expect(member.league).toBe(1);
    expect(Number(await revisions())).toBeGreaterThan(0);

    const overview = await getLeagueOverview(db, userId, noon(week(-1)), ENV);
    expect(overview?.weeklyResult).not.toBeNull();
    await markLeagueResultSeen(db, userId, overview?.weeklyResult?.weekStart ?? "");
    expect((await getLeagueOverview(db, userId, noon(week(-1)), ENV))?.weeklyResult).toBeNull();
  });

  it("bayrak kapalıyken kayıt yok; hesaplar birbirini görmez; silmede her şey gider", async () => {
    const userId = await newUser("kapali");
    expect(await getLeagueOverview(db, userId, new Date(), {})).toBeNull();
    const other = await newUser("diger");
    await syncLeague(db, userId, new Date(), ENV);
    await syncLeague(db, other, new Date(), ENV);
    const t = await turn(userId, "vazo", [products[4] as number]);
    await noteLeagueTurnResult(db, t.turnId);
    expect((await getLeagueOverview(db, other, new Date(), ENV))?.lp).toBe(0);
    const exported = await exportUserData(db, userId);
    expect(exported.league.events).toHaveLength(1);
    expect((await exportUserData(db, other)).league.events).toHaveLength(0);
    await deleteAccount(db, userId);
    const left = await db.execute(sql`
      SELECT 1 FROM league_member WHERE user_id = ${userId}
      UNION ALL SELECT 1 FROM league_event WHERE user_id = ${userId}
      UNION ALL SELECT 1 FROM league_badge WHERE user_id = ${userId}`);
    expect(left.rows).toHaveLength(0);
  });
});
