import { randomUUID } from "node:crypto";
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteAccount } from "../account/delete-account.ts";
import { removeSavedItem, saveItem } from "../account/saved-items.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { setAdultDeclaration } from "./adult.ts";
import { getMpOverview, markMpSeen } from "./mp-overview.ts";
import { syncMp } from "./mp-store.ts";
import { recordLeagueSource, syncLeague } from "./store.ts";
import { addDays, istanbulDay } from "./week.ts";

const ENV = { LEAGUE_ENABLED: "on", LEAGUE_USERS: "*", MP_ENABLED: "on", MP_USERS: "*" };
const users: number[] = [];
let db: Database;
let product = 0;

async function newUser(tag: string): Promise<number> {
  const result = await db.execute<{ id: string }>(sql`
    INSERT INTO app_user (email) VALUES (${`mp-${tag}-${Date.now()}@example.test`}) RETURNING id`);
  const id = Number(result.rows[0]?.id);
  users.push(id);
  // 18+ beyani katilimdan cok once: mevcut kurallar oldugu gibi sinanir (karar 0387).
  await setAdultDeclaration(db, id, true, new Date(Date.now() - 400 * 86_400_000));
  return id;
}

/** `offset` gun once, o gunun `n`. arastirmasi. */
const research = (userId: number, offset: number, n = 1, flavor: "text" | "image" = "text") =>
  recordLeagueSource(db, {
    kind: "research",
    userId,
    sourceKey: `t:${randomUUID()}`,
    occurredAt:
      offset === 0 ? new Date() : new Date(`${addDays(istanbulDay(), -offset)}T09:0${n}:00+03:00`),
    productIds: [product],
    intent: { query: `urun ${offset} ${n} ${randomUUID()}` },
    flavor,
  });

/** Uyeligi gecmise ceker; gercek kullanicida katilim ilk ziyarettir. */
async function join(userId: number, daysAgo: number): Promise<void> {
  const at = new Date(Date.now() - daysAgo * 86_400_000);
  await syncLeague(db, userId, at, ENV);
  await syncMp(db, userId, { now: at, env: ENV, force: true });
}

const total = async (userId: number, category: string) =>
  Number(
    (
      await db.execute<{ n: string }>(sql`
        SELECT coalesce(sum(amount), 0) AS n FROM mp_ledger
         WHERE user_id = ${userId} AND category = ${category}`)
    ).rows[0]?.n,
  );

describe("manipuan - entegrasyon (gerçek Postgres)", () => {
  beforeAll(async () => {
    db = getTestDb();
    Object.assign(process.env, ENV);
    const found = await db.execute<{ id: string }>(sql`SELECT id FROM product ORDER BY id LIMIT 1`);
    product = Number(found.rows[0]?.id);
  });
  afterAll(async () => {
    for (const key of Object.keys(ENV)) delete process.env[key];
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM saved_item WHERE user_id = ANY($1)", [users]);
      await client.query("DELETE FROM app_user WHERE id = ANY($1)", [users]);
    });
  });

  it("günlük, ilk görevler ve tekrarlar; paralel eşitleme çift ödemez", async () => {
    const userId = await newUser("gunluk");
    await join(userId, 0);
    await research(userId, 0, 1);
    await research(userId, 0, 2, "image");
    await research(userId, 0, 3);
    await saveItem(db, { userId, productId: product });
    await removeSavedItem(db, { userId, productId: product });
    await saveItem(db, { userId, productId: product });
    await Promise.all(
      Array.from({ length: 6 }, () => syncMp(db, userId, { env: ENV, force: true })),
    );
    expect(await total(userId, "daily")).toBe(3);
    // sohbet 10 + gorsel 10 + favori 5; hesap odulu katilimdan once acildigi icin yok/var
    const view = await getMpOverview(db, userId, new Date(), ENV);
    const done = view?.oneTime.filter((task) => task.done).map((task) => task.key);
    expect(done).toEqual(expect.arrayContaining(["chat", "image", "save"]));
    expect(view?.balance).toBe((view?.entries ?? []).reduce((sum, entry) => sum + entry.amount, 0));
    expect(view?.notice?.total).toBe(view?.balance);
    await markMpSeen(db, userId, view?.notice?.lastId ?? 0);
    expect((await getMpOverview(db, userId, new Date(), ENV))?.notice).toBeNull();
  });

  it("seri: eşikler, 30 günlük döngü ve kayan pencerede en çok 50", async () => {
    const userId = await newUser("seri");
    await join(userId, 45);
    for (let offset = 40; offset >= 0; offset--) await research(userId, offset);
    const view = await getMpOverview(db, userId, new Date(), ENV);
    expect(view?.streak.current).toBe(41);
    // 3+5+10+12+20 = 50; 33. gun ve 37. gun esikleri pencere dolu oldugu icin kisilir/verilmez.
    const rows = await db.execute<{ day: string; amount: number }>(sql`
      SELECT day::text AS day, amount FROM mp_ledger
       WHERE user_id = ${userId} AND category = 'streak' ORDER BY day`);
    for (const row of rows.rows) {
      const floor = addDays(row.day, -29);
      const window = rows.rows
        .filter((r) => r.day >= floor && r.day <= row.day)
        .reduce((sum, r) => sum + Number(r.amount), 0);
      expect(window).toBeLessThanOrEqual(50);
    }
    expect(view?.achievements.find((a) => a.key === "days:30")?.unlockedAt).not.toBeNull();
    expect(view?.achievements.find((a) => a.key === "researches:10")?.unlockedAt).not.toBeNull();
    expect(await total(userId, "achievement")).toBe(15);
    const byDay = await db.execute<{ n: string }>(sql`
      SELECT max(s) AS n FROM (SELECT sum(amount) s FROM mp_ledger
        WHERE user_id = ${userId} AND category = 'daily' GROUP BY day) x`);
    expect(Number(byDay.rows[0]?.n)).toBeLessThanOrEqual(5);
    expect(view?.month.used).toBeLessThanOrEqual(100);
  });

  it("katılımdan önceki hareket ödenmez; kapalı ve salt okunur modda yazım yok", async () => {
    const userId = await newUser("kapali");
    await syncLeague(db, userId, new Date(Date.now() - 5 * 86_400_000), ENV);
    const off = { ...ENV, MP_ENABLED: "" };
    await syncMp(db, userId, { env: off, force: true });
    expect(await getMpOverview(db, userId, new Date(), off)).toBeNull();
    const readonly = { ...ENV, MP_ENABLED: "readonly" };
    expect((await getMpOverview(db, userId, new Date(), readonly))?.balance).toBe(0);
    await db.execute(sql`
      INSERT INTO saved_item (user_id, product_id, created_at)
      VALUES (${userId}, ${product}, now() - interval '2 days')`);
    await syncMp(db, userId, { env: ENV, force: true });
    // Katilimdan iki gun onceki favori odenmez (yeni hesap odulu ayrica verilir).
    const paid = await db.execute(sql`
      SELECT 1 FROM mp_ledger WHERE user_id = ${userId} AND award_key = 'once:save'`);
    expect(paid.rows).toHaveLength(0);
  });

  it("defter silinemez/değiştirilemez; hesap silinince gider", async () => {
    const userId = await newUser("silme");
    await join(userId, 0);
    await research(userId, 0);
    await expect(
      db.execute(sql`UPDATE mp_ledger SET amount = 999 WHERE user_id = ${userId}`),
    ).rejects.toThrow();
    await expect(
      db.execute(sql`DELETE FROM mp_ledger WHERE user_id = ${userId}`),
    ).rejects.toThrow();
    await deleteAccount(db, userId);
    const left = await db.execute(sql`
      SELECT 1 FROM mp_ledger WHERE user_id = ${userId}
      UNION ALL SELECT 1 FROM mp_member WHERE user_id = ${userId}`);
    expect(left.rows).toHaveLength(0);
  });
});
