import { randomUUID } from "node:crypto";
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdminActor } from "../admin/capabilities.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { setAdultDeclaration } from "./adult.ts";
import { getMpOverview } from "./mp-overview.ts";
import { availableMp, recordMpPauses, syncMp } from "./mp-store.ts";
import { requestRedemption, settleRedemption } from "./redemption.ts";
import { awardMpFeedback, blockMpInvite, createMpReport, decideMpReport } from "./reports.ts";
import { recordLeagueSource, syncLeague } from "./store.ts";
import { addDays, istanbulDay } from "./week.ts";

const ENV = {
  LEAGUE_ENABLED: "on",
  LEAGUE_USERS: "*",
  MP_ENABLED: "on",
  MP_USERS: "*",
  INVITE_MP_ENABLED: "on",
  PURCHASE_MP_ENABLED: "on",
  REPORT_ENABLED: "on",
  REWARD_ENABLED: "on",
};
const users: number[] = [];
const products: number[] = [];
let db: Database;
let merchant = 0;
let offer = 0;
let admin: AdminActor;
const run = Date.now();

async function newUser(tag: string, ageDays = 0): Promise<number> {
  const result = await db.execute<{ id: string }>(sql`
    INSERT INTO app_user (email, created_at)
    VALUES (${`p3-${tag}-${run}-${users.length}@example.test`},
            now() - make_interval(days => ${ageDays})) RETURNING id`);
  const id = Number(result.rows[0]?.id);
  users.push(id);
  // 18+ beyani katilimdan cok once: mevcut kurallar oldugu gibi sinanir (karar 0403).
  await setAdultDeclaration(db, id, true, new Date(Date.now() - 400 * 86_400_000));
  return id;
}

const atDaysAgo = (offset: number) =>
  offset === 0 ? new Date() : new Date(`${addDays(istanbulDay(), -offset)}T09:00:00+03:00`);

const research = (userId: number, offset: number) =>
  recordLeagueSource(db, {
    kind: "research",
    userId,
    sourceKey: `t:${randomUUID()}`,
    occurredAt: atDaysAgo(offset),
    productIds: [products[0] as number],
    intent: { query: `urun ${randomUUID()}` },
    flavor: "text",
  });

async function join(userId: number, daysAgo: number): Promise<void> {
  const at = new Date(Date.now() - daysAgo * 86_400_000);
  await syncLeague(db, userId, at, ENV);
  await syncMp(db, userId, { now: at, env: ENV, force: true });
}

const sync = (userId: number, env: Record<string, string> = ENV) =>
  syncMp(db, userId, { env, force: true });

const sumOf = async (userId: number, prefix: string) =>
  Number(
    (
      await db.execute<{ n: string }>(sql`
        SELECT coalesce(sum(amount), 0) AS n FROM mp_ledger
         WHERE user_id = ${userId} AND award_key LIKE ${`${prefix}%`}`)
    ).rows[0]?.n,
  );

/** Testte bakiye kurmak icin dogrudan defter satiri. */
const credit = (userId: number, amount: number) =>
  db.execute(sql`
    INSERT INTO mp_ledger (user_id, award_key, category, amount, day)
    VALUES (${userId}, ${`test:${randomUUID()}`}, 'purchase', ${amount}, current_date)`);

async function product(): Promise<number> {
  const slug = `p3-${run}-${products.length}`;
  const result = await db.execute<{ id: string }>(sql`
    INSERT INTO product (slug, title) VALUES (${slug}, ${slug}) RETURNING id`);
  const id = Number(result.rows[0]?.id);
  products.push(id);
  return id;
}

beforeAll(async () => {
  db = getTestDb();
  await product();
  const m = await db.execute<{ id: string }>(sql`
    INSERT INTO merchant (name, slug, domain, source_type)
    VALUES (${`p3 ${run}`}, ${`p3-${run}`}, ${`p3-${run}.example.test`}, 'api') RETURNING id`);
  merchant = Number(m.rows[0]?.id);
  const o = await db.execute<{ id: string }>(sql`
    INSERT INTO offer (merchant_id, external_id, url, title_raw, product_id)
    VALUES (${merchant}, ${`p3-${run}`}, 'https://example.test/p', 'p3', ${products[0]})
    RETURNING id`);
  offer = Number(o.rows[0]?.id);
  const adminId = await newUser("admin");
  await db.execute(sql`UPDATE app_user SET role = 'admin' WHERE id = ${adminId}`);
  admin = { userId: adminId, role: "admin" } as AdminActor;
});

afterAll(async () => {
  await withOwnerClient(async (client) => {
    await client.query("DELETE FROM conversion WHERE merchant_id = $1", [merchant]);
    await client.query("DELETE FROM click WHERE user_id = ANY($1)", [users]);
    await client.query("DELETE FROM saved_item WHERE user_id = ANY($1)", [users]);
    await client.query("DELETE FROM feedback WHERE user_id = ANY($1)", [users]);
    await client.query("DELETE FROM app_user WHERE id = ANY($1) AND role <> 'admin'", [users]);
    await client.query("DELETE FROM offer WHERE merchant_id = $1", [merchant]);
    await client.query("DELETE FROM merchant WHERE id = $1", [merchant]);
  });
});

describe("closed period", () => {
  it("never pays actions taken while earning was off, but pays later ones", async () => {
    const user = await newUser("pause");
    await join(user, 5);
    const save = (hoursAgo: number) =>
      db.execute(sql`
        INSERT INTO saved_item (user_id, product_id, created_at)
        VALUES (${user}, ${products[0]}, now() - make_interval(hours => ${hoursAgo}))`);
    await recordMpPauses(db, { ...ENV, MP_ENABLED: "readonly" }, atDaysAgo(3));
    await research(user, 2);
    await save(48);
    await recordMpPauses(db, ENV, atDaysAgo(1));
    await sync(user);
    expect(await sumOf(user, "once:chat")).toBe(0);
    expect(await sumOf(user, "once:save")).toBe(0);
    expect(await sumOf(user, "daily:")).toBe(0);
    await research(user, 0);
    await sync(user);
    expect(await sumOf(user, "once:chat")).toBe(10);
    expect(await sumOf(user, "daily:")).toBe(2);
  });
});

describe("invite", () => {
  async function invite(inviter: number): Promise<{ invitee: number; referral: number }> {
    const invitee = await newUser("invitee", 20);
    const row = await db.execute<{ id: string }>(sql`
      INSERT INTO referral (inviter_user_id, invitee_user_id, created_at)
      VALUES (${inviter}, ${invitee}, now() - interval '20 days') RETURNING id`);
    await join(invitee, 19);
    return { invitee, referral: Number(row.rows[0]?.id) };
  }

  it("beyanı olmayan davetlinin adımı davet edene puan getirmez", async () => {
    const inviter = await newUser("inviter-yas");
    await join(inviter, 25);
    const { invitee } = await invite(inviter);
    await setAdultDeclaration(db, invitee, false);
    for (let day = 15; day >= 1; day--) await research(invitee, day);
    await sync(inviter);
    expect(await sumOf(inviter, "invite:")).toBe(0);
  });

  it("pays stages from invitee research days, once", async () => {
    const inviter = await newUser("inviter");
    await join(inviter, 25);
    const { invitee } = await invite(inviter);
    for (let day = 15; day >= 1; day--) await research(invitee, day);
    await sync(inviter);
    await sync(inviter);
    await sync(invitee);
    expect(await sumOf(inviter, "invite:")).toBe(50);
    expect(await sumOf(invitee, "invitee:")).toBe(20);
  });

  it("stops at five invitees a month and reverses a cancelled one", async () => {
    const inviter = await newUser("inviter-cap");
    await join(inviter, 25);
    const invites = [];
    for (let i = 0; i < 6; i++) {
      const item = await invite(inviter);
      await research(item.invitee, 0);
      invites.push(item);
    }
    await Promise.all([sync(inviter), sync(inviter)]);
    expect(await sumOf(inviter, "invite:")).toBe(25);
    const first = invites[0] as { referral: number };
    await blockMpInvite(
      db,
      admin,
      { referralId: first.referral, status: "cancelled", reason: "test iptali" },
      ENV,
    );
    expect(await sumOf(inviter, "reversal:invite:")).toBe(-5);
    await sync(inviter);
    expect(await sumOf(inviter, "reversal:invite:")).toBe(-5);
  });
});

describe("purchase", () => {
  async function buy(user: number, commission: number, status: string): Promise<number> {
    const click = randomUUID();
    await db.execute(sql`
      INSERT INTO click (id, user_id, session_id, offer_id, channel, surface)
      VALUES (${click}::uuid, ${user}, gen_random_uuid()::text, ${offer}, 'web', 'product')`);
    const row = await db.execute<{ id: string }>(sql`
      INSERT INTO conversion (click_id, merchant_id, external_order_id, order_value, commission,
                              status, occurred_at)
      VALUES (${click}::uuid, ${merchant}, ${randomUUID()}, ${commission * 10}, ${commission},
              ${status}, now()) RETURNING id`);
    return Number(row.rows[0]?.id);
  }
  const set = (id: number, status: string, commission: number) =>
    db.execute(sql`
      UPDATE conversion SET status = ${status}, commission = ${commission} WHERE id = ${id}`);

  it("credits confirmed commission, follows partial and full refunds", async () => {
    const user = await newUser("buyer");
    await join(user, 1);
    const id = await buy(user, 20_000, "pending");
    await sync(user);
    const base = await availableMp(db, user);
    expect((await getMpOverview(db, user, new Date(), ENV))?.pendingPurchase).toBe(400);
    await set(id, "confirmed", 20_000);
    await sync(user);
    await sync(user);
    expect(await sumOf(user, "purchase:")).toBe(400);
    await set(id, "confirmed", 10_000);
    await sync(user);
    expect((await availableMp(db, user)) - base).toBe(200);
    await set(id, "cancelled", 0);
    await sync(user);
    await sync(user);
    expect(await availableMp(db, user)).toBe(base);
  });
});

describe("contributions", () => {
  it("pays an approved report once per issue and awards feedback by monthly limit", async () => {
    const [a, b] = [await newUser("report-a"), await newUser("report-b")];
    await join(a, 1);
    await join(b, 1);
    const item = await product();
    const report = async (user: number) => {
      expect(await createMpReport(db, user, { kind: "price", productId: item }, ENV)).toBe(
        "received",
      );
      expect(await createMpReport(db, user, { kind: "price", productId: item }, ENV)).toBe(
        "duplicate",
      );
      const row = await db.execute<{ id: string }>(sql`
        SELECT id FROM mp_report WHERE user_id = ${user} AND product_id = ${item}`);
      return Number(row.rows[0]?.id);
    };
    const first = await report(a);
    const second = await report(b);
    expect(await decideMpReport(db, admin, { reportId: first, approve: true }, ENV)).toBe(
      "approved",
    );
    expect(await decideMpReport(db, admin, { reportId: second, approve: true }, ENV)).toBe(
      "duplicate",
    );
    expect(await sumOf(a, "report:")).toBe(3);
    expect(await sumOf(b, "report:")).toBe(0);
    for (let i = 0; i < 2; i++) {
      const row = await db.execute<{ id: string }>(sql`
        INSERT INTO feedback (user_id, category, title, message, source)
        VALUES (${a}, 'bug', 'test', 'test', 'early_access') RETURNING id`);
      const feedbackId = Number(row.rows[0]?.id);
      expect(await awardMpFeedback(db, admin, { feedbackId, kind: "bug" }, ENV)).toBe("awarded");
      expect(await awardMpFeedback(db, admin, { feedbackId, kind: "bug" }, ENV)).toBe("already");
    }
    expect(await sumOf(a, "feedback:bug:")).toBe(20);
  });
});

describe("redemption", () => {
  async function eligible(balance: number): Promise<number> {
    const user = await newUser("redeem", 60);
    await join(user, 40);
    for (let day = 20; day > 5; day--) await research(user, day);
    await db.execute(sql`
      INSERT INTO user_identity (user_id, provider, provider_subject)
      VALUES (${user}, 'phone', ${`+90555${String(user).padStart(7, "0")}`})`);
    await credit(user, balance - (await availableMp(db, user)));
    return user;
  }
  const ask = (user: number, key = randomUUID()) =>
    requestRedemption(db, user, { amount: 2500, requestKey: key }, { env: ENV });

  it("refuses 2.499 and lets only one of two parallel requests reserve 2.500", async () => {
    expect(await ask(await eligible(2499))).toEqual({ status: "refused", reason: "balance" });
    const user = await eligible(2500);
    const results = await Promise.all([ask(user), ask(user)]);
    expect(results.map((item) => item.status).sort()).toEqual(["refused", "reserved"]);
    expect(await availableMp(db, user)).toBe(0);
  });

  it("releases on failure, keeps unknown reserved, spends once on success", async () => {
    const user = await eligible(2500);
    const key = randomUUID();
    const reserved = await ask(user, key);
    if (reserved.status !== "reserved") throw new Error("reservation expected");
    expect(await ask(user, key)).toEqual({ status: "existing", id: reserved.id });
    await settleRedemption(db, { redemptionId: reserved.id, outcome: "released" });
    expect(await availableMp(db, user)).toBe(2500);
    const again = await ask(user);
    if (again.status !== "reserved") throw new Error("reservation expected");
    await settleRedemption(db, { redemptionId: again.id, outcome: "unknown" });
    expect(await availableMp(db, user)).toBe(0);
    expect(await settleRedemption(db, { redemptionId: again.id, outcome: "fulfilled" })).toBe(true);
    expect(await settleRedemption(db, { redemptionId: again.id, outcome: "fulfilled" })).toBe(
      false,
    );
    expect(await sumOf(user, "redeem:")).toBe(-2500);
    expect(await availableMp(db, user)).toBe(0);
  });

  it("requires a verified phone", async () => {
    const user = await eligible(2500);
    await db.execute(sql`DELETE FROM user_identity WHERE user_id = ${user}`);
    expect(await ask(user)).toEqual({ status: "refused", reason: "phone" });
  });
});
