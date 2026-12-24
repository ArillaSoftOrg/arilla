/**
 * `searchLive`/`resolveLive` GERÇEK yerel Redis ile (bütçe Lua betiği + tek-uçuş kilidi), sentetik SerpApi
 * yanıtı ve sahte veritabanıyla: eş zamanlı çağrılarda kredi tavanı aşılamaz. Gerçek SerpApi'ye istek ATILMAZ.
 * Uzak bir test ayı kullanılır (2101-07); gerçek sayaçlara dokunulmaz.
 */
import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { getRedis } from "../redis/client.ts";
import { readLiveUsage } from "./live-budget.ts";
import { LIVE_LIMIT_DEFAULTS, type LiveLimits } from "./live-config.ts";
import { resolveLive, searchLive } from "./live-service.ts";
import type { LiveProduct } from "./live-types.ts";
import { createSerpApiProvider } from "./serpapi/provider.ts";

const KEY = "SENTETIKANAHTAR0123456789abcdef";
const fixture = (name: string): string =>
  readFileSync(new URL(`./serpapi/__fixtures__/${name}`, import.meta.url), "utf8");
const NOW = new Date(Date.UTC(2101, 6, 10, 12, 30, 0));

afterAll(async () => {
  const redis = getRedis();
  let cursor = "0";
  do {
    const [next, found] = await redis.scan(cursor, "MATCH", "live-shopping:*2101-*", "COUNT", 500);
    cursor = next;
    if (found.length > 0) await redis.del(...found);
  } while (cursor !== "0");
  redis.disconnect();
});

describe("canlı servis (gerçek Redis, sentetik SerpApi)", () => {
  const inserted: Record<string, unknown>[][] = [];
  const db = {
    insert: () => ({
      values: async (rows: Record<string, unknown>[]) => {
        inserted.push(rows);
      },
    }),
  } as never;
  const gate = { check: async () => ({ ok: true as const }) };

  function setup() {
    const calls: string[] = [];
    const fetchImpl = (async (input: URL | string) => {
      const url = new URL(String(input));
      const immersive = url.searchParams.get("engine") === "google_immersive_product";
      calls.push(immersive ? "immersive" : "search");
      await new Promise((r) => setTimeout(r, 15));
      return new Response(fixture(immersive ? "immersive-multi-store.json" : "shopping-tr.json"));
    }) as unknown as typeof fetch;
    const provider = createSerpApiProvider({ apiKey: KEY, fetch: fetchImpl });
    const deps = (limits: LiveLimits) => ({
      env: { LIVE_SHOPPING_ENABLED: "true", SERPAPI_API_KEY: KEY },
      provider,
      planGate: gate,
      limits,
      now: () => NOW,
    });
    return { calls, deps };
  }

  it("30 eş zamanlı kullanıcı, sistem saat tavanı 5: SerpApi'ye TAM 5 istek, api_usage 5 satır", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { calls, deps } = setup();
    inserted.length = 0;
    const limits: LiveLimits = {
      ...LIVE_LIMIT_DEFAULTS,
      daily: 100,
      hourly: 5,
      userHour: { search: 100, resolve: 100 },
      userDay: { search: 100, resolve: 100 },
    };
    const results = await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        searchLive(
          db,
          { kind: "text", text: `kablosuz kulaklık model ${i}` },
          { userId: 1000 + i, ip: null },
          deps(limits),
        ),
      ),
    );
    expect(results.filter((r) => r.status === "ok")).toHaveLength(5);
    expect(
      results.filter((r) => r.status === "limited" && r.denial === "system_hour"),
    ).toHaveLength(25);
    expect(calls.filter((c) => c === "search")).toHaveLength(5);
    expect(inserted).toHaveLength(5);
    const usage = await readLiveUsage(NOW);
    expect(usage.hour).toEqual({ total: 5, search: 5, resolve: 0 });
  });

  it("aynı kullanıcı aynı sorguyu 10 kez eş zamanlı gönderir: gerçek Redis kilidiyle TEK istek", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { calls, deps } = setup();
    const limits: LiveLimits = {
      ...LIVE_LIMIT_DEFAULTS,
      daily: 1000,
      hourly: 1000,
      monthly: 1000,
      userHour: { search: 1000, resolve: 1000 },
      userDay: { search: 1000, resolve: 1000 },
    };
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        searchLive(
          db,
          { kind: "text", text: "tek istek kulaklık" },
          { userId: 77, ip: null },
          deps(limits),
        ),
      ),
    );
    expect(results.filter((r) => r.status === "ok")).toHaveLength(1);
    expect(results.filter((r) => r.status === "busy")).toHaveLength(9);
    expect(calls.filter((c) => c === "search")).toHaveLength(1);
  });

  it("arama ve ürün detayı gerçek Redis'te ayrı sayılır", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { calls, deps } = setup();
    const limits: LiveLimits = {
      ...LIVE_LIMIT_DEFAULTS,
      monthly: 1000,
      daily: 1000,
      hourly: 1000,
      userHour: { search: 1000, resolve: 1000 },
      userDay: { search: 1000, resolve: 1000 },
    };
    const before = await readLiveUsage(NOW);
    const search = await searchLive(
      db,
      { kind: "text", text: "ayri sayim kulaklık" },
      { userId: 5, ip: null },
      deps(limits),
    );
    const product = search.page?.products[0] as LiveProduct;
    const resolved = await resolveLive(
      db,
      { productId: product.id, handle: product.offers[0]?.handle as never },
      { userId: 5, ip: null },
      deps(limits),
    );
    expect(resolved.status).toBe("ok");
    const after = await readLiveUsage(NOW);
    expect(after.hour.search - before.hour.search).toBe(1);
    expect(after.hour.resolve - before.hour.resolve).toBe(1);
    expect(after.hour.total - before.hour.total).toBe(2);
    expect(calls.slice(-2)).toEqual(["search", "immersive"]);
  });
});
