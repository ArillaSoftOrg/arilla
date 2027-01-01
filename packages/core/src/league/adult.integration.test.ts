import { randomUUID } from "node:crypto";
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { adultDeclaredAt, setAdultDeclaration } from "./adult.ts";
import { getMpOverview } from "./mp-overview.ts";
import { syncMp } from "./mp-store.ts";
import { requestRedemption } from "./redemption.ts";
import { recordLeagueSource, syncLeague } from "./store.ts";

const ENV = {
  LEAGUE_ENABLED: "on",
  LEAGUE_USERS: "*",
  MP_ENABLED: "on",
  MP_USERS: "*",
  REWARD_ENABLED: "on",
};
const users: number[] = [];
let db: Database;
let product = 0;

async function newUser(tag: string): Promise<number> {
  const result = await db.execute<{ id: string }>(sql`
    INSERT INTO app_user (email) VALUES (${`age-${tag}-${Date.now()}@example.test`}) RETURNING id`);
  const id = Number(result.rows[0]?.id);
  users.push(id);
  return id;
}

const research = (userId: number) =>
  recordLeagueSource(db, {
    kind: "research",
    userId,
    sourceKey: `t:${randomUUID()}`,
    occurredAt: new Date(),
    productIds: [product],
    intent: { query: `urun ${randomUUID()}` },
    flavor: "text",
  });

const entries = async (userId: number) =>
  Number(
    (
      await db.execute<{ n: string }>(
        sql`SELECT count(*) AS n FROM mp_ledger WHERE user_id = ${userId}`,
      )
    ).rows[0]?.n,
  );

describe("manipuan 18+ beyani (karar 0387)", () => {
  beforeAll(async () => {
    db = getTestDb();
    Object.assign(process.env, ENV);
    const found = await db.execute<{ id: string }>(sql`SELECT id FROM product ORDER BY id LIMIT 1`);
    product = Number(found.rows[0]?.id);
  });
  afterAll(async () => {
    for (const key of Object.keys(ENV)) delete process.env[key];
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM app_user WHERE id = ANY($1)", [users]);
    });
  });

  it("beyansız hesaba hiçbir şey yazılmaz ve ödül talebi `age` ile reddedilir", async () => {
    const userId = await newUser("yok");
    await syncLeague(db, userId, new Date(), ENV);
    await research(userId);
    await syncMp(db, userId, { env: ENV, force: true });
    expect(await entries(userId)).toBe(0);
    expect((await getMpOverview(db, userId, new Date(), ENV))?.adultDeclared).toBe(false);
    expect(
      await requestRedemption(db, userId, { amount: 2500, requestKey: randomUUID() }, { env: ENV }),
    ).toEqual({ status: "refused", reason: "age" });
  });

  it("beyandan önceki hareket ödenmez; sonraki ödenir; geri alınca kazanım durur", async () => {
    const userId = await newUser("sonra");
    await syncLeague(db, userId, new Date(), ENV);
    await research(userId);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await setAdultDeclaration(db, userId, true);
    await syncMp(db, userId, { env: ENV, force: true });
    const daily = async () =>
      Number(
        (
          await db.execute<{ n: string }>(sql`
            SELECT count(*) AS n FROM mp_ledger WHERE user_id = ${userId} AND category = 'daily'`)
        ).rows[0]?.n,
      );
    expect(await daily()).toBe(0);
    await research(userId);
    expect(await daily()).toBe(1);

    await setAdultDeclaration(db, userId, false);
    expect(await adultDeclaredAt(db, userId)).toBeNull();
    const before = await entries(userId);
    await research(userId);
    expect(await entries(userId)).toBe(before);
  });

  it("yinelenen beyan ilk beyan anını korur", async () => {
    const userId = await newUser("tekrar");
    const first = new Date(Date.now() - 86_400_000);
    await setAdultDeclaration(db, userId, true, first);
    await setAdultDeclaration(db, userId, true);
    expect((await adultDeclaredAt(db, userId))?.getTime()).toBe(first.getTime());
  });
});
