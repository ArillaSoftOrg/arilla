/**
 * SerpApi kredi bütçesi, GERÇEK yerel Redis ile (Lua betiği): çok pencereli atomik ayırma, eş zamanlı
 * çağrılarda tavan aşılamaz, ret hiçbir sayacı değiştirmez, iade, ttl, fail-closed. Gerçek günün sayaçlarına
 * dokunmamak için uzak bir test günü (2101) kullanılır.
 *
 *   REDIS_URL=redis://127.0.0.1:<port> pnpm --filter @arilla/core test:integration -- live-budget
 */
import Redis from "ioredis";
import { afterAll, describe, expect, it } from "vitest";
import { getRedis, RedisUnavailableError } from "../redis/client.ts";
import {
  planLiveCounters,
  readLiveUsage,
  reserveLiveCredits,
  settleLiveCredits,
} from "./live-budget.ts";
import { LIVE_LIMIT_DEFAULTS, type LiveLimits, type LiveOperation } from "./live-config.ts";

/**
 * 2101 yılında, her test KENDİ AYINI kullanır (`monthIndex` 0-11): aylık sayaç testler arasında taşmasın.
 * Gerçek günün sayaçlarına dokunulmaz.
 */
const at = (monthIndex: number, hourUtc = 12): Date =>
  new Date(Date.UTC(2101, monthIndex, 10, hourUtc, 30, 0));

const wide: LiveLimits = {
  monthly: 100_000,
  daily: 100_000,
  hourly: 100_000,
  userHour: { search: 100_000, resolve: 100_000 },
  userDay: { search: 100_000, resolve: 100_000 },
};

const reserve = (operation: LiveOperation, subject: string, limits: LiveLimits, now: Date) =>
  reserveLiveCredits({ operation, subject, limits, now });

async function counters(
  operation: LiveOperation,
  subject: string,
  now: Date,
): Promise<Record<string, number>> {
  const plan = planLiveCounters(operation, subject, wide, now);
  const values = await getRedis().mget(...plan.map((c) => c.key));
  return Object.fromEntries(plan.map((c, i) => [c.key, Number(values[i] ?? 0)]));
}

afterAll(async () => {
  const redis = getRedis();
  let cursor = "0";
  do {
    const [next, keys] = await redis.scan(cursor, "MATCH", "live-shopping:*2101-*", "COUNT", 500);
    cursor = next;
    if (keys.length > 0) await redis.del(...keys);
  } while (cursor !== "0");
  redis.disconnect();
});

describe("reserveLiveCredits (gerçek Redis, Lua)", () => {
  it("YARIŞ: 100 eş zamanlı çağrı sistem saat tavanını (40) aşamaz", async () => {
    const now = at(0);
    const limits: LiveLimits = { ...wide, hourly: 40 };
    const results = await Promise.all(
      Array.from({ length: 100 }, (_, i) => reserve("search", `user:${i}`, limits, now)),
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(40);
    expect(results.filter((r) => !r.allowed && r.denial === "system_hour")).toHaveLength(60);
    expect((await readLiveUsage(now)).hour.total).toBe(40);
  });

  it("YARIŞ: aylık 200 tavanı, arama+detay karışık 500 eş zamanlı çağrıyla aşılamaz", async () => {
    const now = at(1);
    const limits: LiveLimits = { ...wide, monthly: 200 };
    const results = await Promise.all(
      Array.from({ length: 500 }, (_, i) =>
        reserve(i % 3 === 0 ? "resolve" : "search", `user:${i}`, limits, now),
      ),
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(200);
    const usage = await readLiveUsage(now);
    expect(usage.month.total).toBe(200);
    // arama ve detay ayrı ölçülür ve toplamı toplam sayaca eşittir
    expect(usage.month.search + usage.month.resolve).toBe(200);
    expect(usage.month.search).toBeGreaterThan(0);
    expect(usage.month.resolve).toBeGreaterThan(0);
  });

  it("YARIŞ: tek kullanıcının saatlik arama sınırı (3) eş zamanlı çağrıyla aşılamaz; detay ayrı", async () => {
    const now = at(2);
    const limits: LiveLimits = { ...wide, userHour: { search: 3, resolve: 6 } };
    const searches = await Promise.all(
      Array.from({ length: 50 }, () => reserve("search", "user:42", limits, now)),
    );
    expect(searches.filter((r) => r.allowed)).toHaveLength(3);
    expect(searches.filter((r) => !r.allowed && r.denial === "user_hour")).toHaveLength(47);
    const resolves = await Promise.all(
      Array.from({ length: 50 }, () => reserve("resolve", "user:42", limits, now)),
    );
    expect(resolves.filter((r) => r.allowed)).toHaveLength(6);
  });

  it("her ret nedeni doğru döner ve ret HİÇBİR sayacı değiştirmez (atomik)", async () => {
    const cases: [string, Partial<LiveLimits>][] = [
      ["system_month", { monthly: 1 }],
      ["system_day", { daily: 1 }],
      ["system_hour", { hourly: 1 }],
      ["user_hour", { userHour: { search: 1, resolve: 1 } }],
      ["user_day", { userDay: { search: 1, resolve: 1 } }],
    ];
    let offset = 3; // ay 3..7
    for (const [denial, over] of cases) {
      const now = at(offset++);
      const limits: LiveLimits = { ...wide, ...over };
      expect((await reserve("search", "user:9", limits, now)).allowed).toBe(true);
      const before = await counters("search", "user:9", now);
      const second = await reserve("search", "user:9", limits, now);
      expect(second, denial).toEqual({ allowed: false, denial });
      expect(await counters("search", "user:9", now), denial).toEqual(before);
    }
  });

  it("iade: hiç denenmediyse (0) tüm sayaçlar eski hâline döner; sıfırın altına inmez", async () => {
    const now = at(8);
    const r = await reserve("resolve", "user:5", wide, now);
    if (!r.allowed) throw new Error("ayrılmalıydı");
    expect(Object.values(await counters("resolve", "user:5", now)).every((v) => v === 1)).toBe(
      true,
    );
    await settleLiveCredits(r.reservation, 0);
    expect(Object.values(await counters("resolve", "user:5", now)).every((v) => v === 0)).toBe(
      true,
    );
    await settleLiveCredits(r.reservation, 0); // çift iade
    expect(Object.values(await counters("resolve", "user:5", now)).every((v) => v === 0)).toBe(
      true,
    );
  });

  it("deneme gittiyse (1) sayaç korunur", async () => {
    const now = at(9);
    const r = await reserve("search", "user:6", wide, now);
    if (!r.allowed) throw new Error("ayrılmalıydı");
    await settleLiveCredits(r.reservation, 1);
    expect(Object.values(await counters("search", "user:6", now)).every((v) => v === 1)).toBe(true);
  });

  it("tüm anahtarlar ttl taşır (sızıntı yok) ve ham sorgu/kimlik içermez", async () => {
    const now = at(10);
    const r = await reserve("search", "ip:abcdef0123", wide, now);
    if (!r.allowed) throw new Error("ayrılmalıydı");
    for (const key of r.reservation.keys) {
      const ttl = await getRedis().ttl(key);
      expect(ttl, key).toBeGreaterThan(0);
      expect(ttl, key).toBeLessThanOrEqual(31 * 24 * 3600 + 6 * 3600);
      expect(key).toMatch(/^live-shopping:(sys|user):/);
    }
    // saat/gün anahtarı ay anahtarından kısa yaşar
    const [month, , day, , hour] = r.reservation.keys;
    expect(await getRedis().ttl(hour as string)).toBeLessThanOrEqual(3600 + 6 * 3600);
    expect(await getRedis().ttl(day as string)).toBeLessThanOrEqual(24 * 3600 + 6 * 3600);
    expect(await getRedis().ttl(month as string)).toBeGreaterThan(
      await getRedis().ttl(day as string),
    );
  });

  it("varsayılan sınırlarla (aylık 200, saatlik 40, günlük 20) ilk 20 çağrı geçer, 21. system_day ile reddedilir", async () => {
    const now = at(11);
    const subjects = Array.from({ length: 30 }, (_, i) => `user:day${i}`);
    const out: string[] = [];
    for (const s of subjects) {
      const r = await reserve("search", s, LIVE_LIMIT_DEFAULTS, now);
      out.push(r.allowed ? "ok" : r.denial);
    }
    expect(out.filter((x) => x === "ok")).toHaveLength(20);
    expect(out.filter((x) => x === "system_day")).toHaveLength(10);
  });

  it("FAIL-CLOSED: Redis'e ulaşılamazsa RedisUnavailableError; izin verilmez", async () => {
    const dead = new Redis("redis://127.0.0.1:1", {
      lazyConnect: true,
      maxRetriesPerRequest: 0,
      commandTimeout: 400,
      retryStrategy: () => null,
    });
    dead.on("error", () => undefined);
    await expect(
      reserveLiveCredits(
        { operation: "search", subject: "user:1", limits: wide, now: at(11) },
        dead,
      ),
    ).rejects.toBeInstanceOf(RedisUnavailableError);
    dead.disconnect();
  });
});
