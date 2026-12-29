import { describe, expect, it } from "vitest";
import { RedisUnavailableError } from "../redis/client.ts";
import {
  planLiveCounters,
  readLiveUsage,
  reserveLiveCredits,
  settleLiveCredits,
} from "./live-budget.ts";
import { LIVE_LIMIT_CEILING, LIVE_LIMIT_DEFAULTS, type LiveLimits } from "./live-config.ts";
import { fakeLiveRedis } from "./live-test-helpers.ts";

/** 2026-12-18 12:30 Istanbul (UTC+3) */
const NOW = new Date(Date.UTC(2026, 11, 18, 9, 30, 0));
const limits = (over: Partial<LiveLimits> = {}): LiveLimits => ({
  ...LIVE_LIMIT_DEFAULTS,
  ...over,
});
const reserve = (
  redis: ReturnType<typeof fakeLiveRedis>,
  operation: "search" | "resolve",
  subject: string,
  l: LiveLimits = limits(),
  now: Date = NOW,
) => reserveLiveCredits({ operation, subject, limits: l, now }, redis.client);

describe("planLiveCounters", () => {
  it("8 sayaç: sistem ay/gün/saat (toplam + işlem), kullanıcı saat/gün (işlem)", () => {
    const plan = planLiveCounters("search", "user:7", limits(), NOW);
    expect(plan.map((c) => c.key)).toEqual([
      "live-shopping:sys:m:2026-12:total",
      "live-shopping:sys:m:2026-12:search",
      "live-shopping:sys:d:2026-12-18:total",
      "live-shopping:sys:d:2026-12-18:search",
      "live-shopping:sys:h:2026-12-18T12:total",
      "live-shopping:sys:h:2026-12-18T12:search",
      "live-shopping:user:user:7:h:2026-12-18T12:search",
      "live-shopping:user:user:7:d:2026-12-18:search",
    ]);
    expect(plan.map((c) => c.cap)).toEqual([200, -1, 20, -1, 40, -1, 3, 8]);
    expect(plan.map((c) => c.denial)).toEqual([
      "system_month",
      null,
      "system_day",
      null,
      "system_hour",
      null,
      "user_hour",
      "user_day",
    ]);
  });

  it("anahtarlar sorgu/ürün/ham kimlik içermez; ttl pencere sonu + pay", () => {
    const plan = planLiveCounters("resolve", "ip:abc123", limits(), NOW);
    for (const c of plan) {
      expect(c.key).toMatch(/^live-shopping:/);
      expect(c.key).not.toMatch(/\s/);
      expect(c.ttlSeconds).toBeGreaterThan(6 * 3600);
    }
    // saat sonu 13:00'a 30 dk + 6 saat pay
    expect(plan[4]?.ttlSeconds).toBe(30 * 60 + 6 * 3600);
    expect(plan[0]?.ttlSeconds).toBeGreaterThan(plan[2]?.ttlSeconds ?? 0);
  });

  it("varsayılan ve tavan: aylık 200, saatlik 40; tavanlar varsayılanın altında değil", () => {
    expect(LIVE_LIMIT_DEFAULTS.monthly).toBe(200);
    expect(LIVE_LIMIT_DEFAULTS.hourly).toBe(40);
    expect(LIVE_LIMIT_CEILING.monthly).toBe(200);
    expect(LIVE_LIMIT_CEILING.hourly).toBe(40);
    expect(LIVE_LIMIT_CEILING.daily).toBeGreaterThanOrEqual(LIVE_LIMIT_DEFAULTS.daily);
  });
});

describe("reserveLiveCredits / settleLiveCredits (atomik sarmalayıcı)", () => {
  it("arama ve ürün detayı AYRI sayılır; sistem toplamı ikisini toplar", async () => {
    const redis = fakeLiveRedis();
    await reserve(redis, "search", "user:1");
    await reserve(redis, "search", "user:1");
    await reserve(redis, "resolve", "user:1");
    const usage = await readLiveUsage(NOW, redis.client);
    expect(usage.month).toEqual({ total: 3, search: 2, resolve: 1 });
    expect(usage.day).toEqual({ total: 3, search: 2, resolve: 1 });
    expect(usage.hour).toEqual({ total: 3, search: 2, resolve: 1 });
  });

  it("her pencere kendi ret nedenini verir ve ret hiçbir sayacı DEĞİŞTİRMEZ", async () => {
    const cases: [string, Partial<LiveLimits>][] = [
      ["system_month", { monthly: 1, daily: 40, hourly: 40 }],
      ["system_day", { monthly: 200, daily: 1, hourly: 40 }],
      ["system_hour", { monthly: 200, daily: 40, hourly: 1 }],
      ["user_hour", { userHour: { search: 1, resolve: 1 }, userDay: { search: 99, resolve: 99 } }],
      ["user_day", { userHour: { search: 99, resolve: 99 }, userDay: { search: 1, resolve: 1 } }],
    ];
    for (const [denial, over] of cases) {
      const redis = fakeLiveRedis();
      const l = limits(over);
      expect((await reserve(redis, "search", "user:1", l)).allowed).toBe(true);
      const before = new Map(redis.store);
      const second = await reserve(redis, "search", "user:1", l);
      expect(second, denial).toEqual({ allowed: false, denial });
      expect(redis.store, denial).toEqual(before); // atomik: kısmi yazım yok
    }
  });

  it("YARIŞ: 100 eş zamanlı çağrı sistem saat tavanını (40) aşamaz", async () => {
    const redis = fakeLiveRedis();
    const l = limits({
      daily: 1000,
      userHour: { search: 1000, resolve: 1000 },
      userDay: { search: 1000, resolve: 1000 },
    });
    const results = await Promise.all(
      Array.from({ length: 100 }, (_, i) => reserve(redis, "search", `user:${i}`, l)),
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(40);
    expect(results.filter((r) => !r.allowed && r.denial === "system_hour")).toHaveLength(60);
    expect((await readLiveUsage(NOW, redis.client)).hour.total).toBe(40);
  });

  it("YARIŞ: aylık 200 tavanı eş zamanlı çağrılarla aşılamaz (saatlik 40 devre dışı)", async () => {
    const redis = fakeLiveRedis();
    const l = limits({
      daily: 1000,
      hourly: 1000,
      userHour: { search: 1000, resolve: 1000 },
      userDay: { search: 1000, resolve: 1000 },
    });
    // 1 saat içinde değil, farklı saatlerde: 12:30 + i dakika yerine saat kaydırma
    const results = await Promise.all(
      Array.from({ length: 250 }, (_, i) =>
        reserve(
          redis,
          i % 2 === 0 ? "search" : "resolve",
          `user:${i}`,
          l,
          new Date(NOW.getTime() + (i % 5) * 3600_000),
        ),
      ),
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(200);
    expect((await readLiveUsage(NOW, redis.client)).month.total).toBe(200);
  });

  it("kullanıcılar birbirini etkilemez", async () => {
    const redis = fakeLiveRedis();
    const l = limits({ userHour: { search: 1, resolve: 1 } });
    expect((await reserve(redis, "search", "user:1", l)).allowed).toBe(true);
    expect((await reserve(redis, "search", "user:1", l)).allowed).toBe(false);
    expect((await reserve(redis, "search", "user:2", l)).allowed).toBe(true);
    // aynı kullanıcı için işlem türü ayrı: detay hâlâ serbest
    expect((await reserve(redis, "resolve", "user:1", l)).allowed).toBe(true);
  });

  it("pencere değişince yeni anahtar: bir sonraki saat yeniden başlar", async () => {
    const redis = fakeLiveRedis();
    const l = limits({ userHour: { search: 1, resolve: 1 } });
    expect((await reserve(redis, "search", "user:1", l)).allowed).toBe(true);
    expect((await reserve(redis, "search", "user:1", l)).allowed).toBe(false);
    const nextHour = new Date(NOW.getTime() + 3600_000);
    expect((await reserve(redis, "search", "user:1", l, nextHour)).allowed).toBe(true);
  });

  it("kesinleştirme: hiç denenmediyse (0) tüm sayaçlar iade edilir, sıfırın altına inmez", async () => {
    const redis = fakeLiveRedis();
    const r = await reserve(redis, "search", "user:1");
    if (!r.allowed) throw new Error("ayrılmalıydı");
    await settleLiveCredits(r.reservation, 0, redis.client);
    expect([...redis.store.values()].every((v) => v === 0)).toBe(true);
    // ikinci iade sıfırın altına indirmez
    await settleLiveCredits(r.reservation, 0, redis.client);
    expect([...redis.store.values()].every((v) => v === 0)).toBe(true);
  });

  it("kesinleştirme: istek gittiyse (1) sayaçlar korunur, betik çağrılmaz", async () => {
    const redis = fakeLiveRedis();
    const r = await reserve(redis, "resolve", "user:1");
    if (!r.allowed) throw new Error("ayrılmalıydı");
    const calls = redis.evalCalls.length;
    await settleLiveCredits(r.reservation, 1, redis.client);
    expect(redis.evalCalls.length).toBe(calls);
    expect((await readLiveUsage(NOW, redis.client)).hour.resolve).toBe(1);
  });

  it("FAIL-CLOSED: Redis hatası RedisUnavailableError verir (çağıran SerpApi'yi çağırmaz)", async () => {
    const redis = fakeLiveRedis();
    redis.failing = true;
    await expect(reserve(redis, "search", "user:1")).rejects.toBeInstanceOf(RedisUnavailableError);
    await expect(readLiveUsage(NOW, redis.client)).rejects.toBeInstanceOf(RedisUnavailableError);
    redis.failing = false;
    const r = await reserve(redis, "search", "user:1");
    if (!r.allowed) throw new Error("ayrılmalıydı");
    redis.failing = true;
    await expect(settleLiveCredits(r.reservation, 0, redis.client)).rejects.toBeInstanceOf(
      RedisUnavailableError,
    );
  });

  it("FAIL-CLOSED: biçimsiz Redis yanıtı izin sayılmaz", async () => {
    for (const reply of [0, 2, "abc", null, -99, 1.5]) {
      const redis = fakeLiveRedis();
      redis.forcedReply = reply;
      await expect(reserve(redis, "search", "user:1"), String(reply)).rejects.toBeInstanceOf(
        RedisUnavailableError,
      );
    }
  });

  it("geçersiz miktar reddedilir", async () => {
    const redis = fakeLiveRedis();
    for (const amount of [0, -1, 1.5]) {
      await expect(
        reserveLiveCredits(
          { operation: "search", subject: "user:1", limits: limits(), amount },
          redis.client,
        ),
      ).rejects.toThrow();
    }
    expect(redis.evalCalls).toEqual([]);
  });
});
