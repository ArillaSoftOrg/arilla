import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RedisUnavailableError } from "../redis/client.ts";
import type { WebSearchFlight } from "./guard.ts";
import { reserveLiveCredits, settleLiveCredits } from "./live-budget.ts";
import { LIVE_LIMIT_DEFAULTS, type LiveLimits } from "./live-config.ts";
import type { PlanDecision, PlanGate } from "./live-plan.ts";
import { resolveLive, searchLive } from "./live-service.ts";
import { fakeLiveRedis } from "./live-test-helpers.ts";
import type { LiveListedOffer, LiveProduct } from "./live-types.ts";
import { SerpApiError } from "./serpapi/client.ts";
import { createSerpApiProvider } from "./serpapi/provider.ts";

const KEY = "SENTETIKANAHTAR0123456789abcdef";
const ENV = { LIVE_SHOPPING_ENABLED: "true", SERPAPI_API_KEY: KEY } as const;
const fixture = (name: string): string =>
  readFileSync(new URL(`./serpapi/__fixtures__/${name}`, import.meta.url), "utf8");

const actor = { userId: 7, ip: null };
const text = { kind: "text", text: "kablosuz kulaklık" } as const;

type Kind = "search" | "immersive" | "account";

describe("live-service (Faz B: koruma akışı, kredi sınırları, kayıt)", () => {
  let fetched: Kind[];
  let inserted: Record<string, unknown>[][];
  let reserved: { operation: string; subject: string }[];
  let settled: { operation: string; attempts: number }[];
  let redis: ReturnType<typeof fakeLiveRedis>;
  let insertFailures: number;

  const db = {
    insert: () => ({
      values: async (rows: Record<string, unknown>[]) => {
        if (insertFailures > 0) {
          insertFailures--;
          throw new Error("db geçici");
        }
        inserted.push(rows);
      },
    }),
  } as never;

  /** Sentetik SerpApi: ağ yok, çağrılar sayılır. `status` ile HTTP durumu zorlanır. */
  function serve(status = 200) {
    return (async (input: URL | string) => {
      const url = new URL(String(input));
      const kind: Kind =
        url.pathname === "/account.json"
          ? "account"
          : url.searchParams.get("engine") === "google_immersive_product"
            ? "immersive"
            : "search";
      fetched.push(kind);
      if (status !== 200) return new Response(JSON.stringify({ error: "x" }), { status });
      const body =
        kind === "account"
          ? fixture("account-free.json")
          : kind === "immersive"
            ? fixture("immersive-multi-store.json")
            : fixture("shopping-tr.json");
      return new Response(body, { status: 200 });
    }) as unknown as typeof fetch;
  }

  const okGate: PlanGate = { check: async (): Promise<PlanDecision> => ({ ok: true }) };

  function memoryFlight(): WebSearchFlight & { held: Set<string> } {
    const held = new Set<string>();
    return {
      held,
      acquire: async (key) => {
        if (held.has(key)) return false;
        held.add(key);
        return true;
      },
      release: async (key) => {
        held.delete(key);
      },
    };
  }

  function deps(over: Record<string, unknown> = {}) {
    return {
      env: ENV,
      provider: createSerpApiProvider({ apiKey: KEY, fetch: serve() }),
      planGate: okGate,
      flight: memoryFlight(),
      budget: {
        reserve: async (input: Parameters<typeof reserveLiveCredits>[0]) => {
          reserved.push({ operation: input.operation, subject: input.subject });
          return reserveLiveCredits(input, redis.client);
        },
        settle: async (r: Parameters<typeof settleLiveCredits>[0], attempts: number) => {
          settled.push({ operation: r.operation, attempts });
          return settleLiveCredits(r, attempts, redis.client);
        },
      },
      ...over,
    };
  }

  beforeEach(() => {
    fetched = [];
    inserted = [];
    reserved = [];
    settled = [];
    insertFailures = 0;
    redis = fakeLiveRedis();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  describe("izin kuralları gevşetilmedi", () => {
    it("bayrak kapalıyken hiçbir şey çalışmaz: sağlayıcı, bütçe, kilit, kayıt", async () => {
      const out = await searchLive(db, text, actor, deps({ env: {} }));
      expect(out).toEqual({ status: "disabled", denial: null, planReason: null, page: null });
      expect(fetched).toEqual([]);
      expect(reserved).toEqual([]);
      expect(inserted).toEqual([]);
      const r = await resolveLive(
        db,
        { productId: "lp_x" as never, handle: {} as never },
        actor,
        deps({ env: {} }),
      );
      expect(r.status).toBe("disabled");
      expect(fetched).toEqual([]);
    });

    it("anahtar yok / biçimsiz anahtar: kapalı", async () => {
      for (const env of [
        { LIVE_SHOPPING_ENABLED: "true" },
        { LIVE_SHOPPING_ENABLED: "true", SERPAPI_API_KEY: "kisa" },
      ]) {
        expect((await searchLive(db, text, actor, deps({ env }))).status).toBe("disabled");
      }
      expect(fetched).toEqual([]);
    });

    it("ÜRETİMDE hukuki onay olmadan açılmaz (enjekte sağlayıcı bayrağı atlatmaz)", async () => {
      const prod = { ...ENV, DEPLOY_ENV: "production" };
      expect((await searchLive(db, text, actor, deps({ env: prod }))).status).toBe("disabled");
      expect(
        (
          await searchLive(
            db,
            text,
            actor,
            deps({ env: { ...prod, WEB_SEARCH_LEGAL_APPROVED: "true" } }),
          )
        ).status,
      ).toBe("disabled");
      expect(fetched).toEqual([]);
      expect(
        (
          await searchLive(
            db,
            text,
            actor,
            deps({ env: { ...prod, LIVE_SHOPPING_LEGAL_APPROVED: "true" } }),
          )
        ).status,
      ).toBe("ok");
    });
  });

  describe("sorgu süzgeci", () => {
    it("kişisel veri / özel nitelikli sorgu SerpApi'ye gitmez, bütçe ayrılmaz", async () => {
      for (const q of ["TR330006100519786457841326", "hamile pantolonu", "a"]) {
        const out = await searchLive(db, { kind: "text", text: q }, actor, deps());
        expect(out.status, q).toBe("ineligible");
      }
      expect(fetched).toEqual([]);
      expect(reserved).toEqual([]);
    });
  });

  describe("plan kapısı (ücretli plana otomatik geçiş yok)", () => {
    it("ücretsiz olmayan / doğrulanamayan / tükenmiş plan: plan_blocked, kredi AYRILMAZ, çağrı yok", async () => {
      const reasons = [
        "not_free_plan",
        "unverifiable",
        "monthly_exhausted",
        "hourly_exhausted",
        "account_error",
      ] as const;
      for (const reason of reasons) {
        const planGate: PlanGate = { check: async () => ({ ok: false, reason }) };
        const out = await searchLive(db, text, actor, deps({ planGate }));
        expect(out).toMatchObject({ status: "plan_blocked", planReason: reason, page: null });
      }
      expect(fetched).toEqual([]);
      expect(reserved).toEqual([]);
      expect(inserted).toEqual([]);
    });

    it("plan kapısı yoksa (enjekte sağlayıcı + kapı verilmemiş) fail-closed", async () => {
      const out = await searchLive(db, text, actor, deps({ planGate: undefined }));
      expect(out).toMatchObject({ status: "plan_blocked", planReason: "unverifiable" });
      expect(fetched).toEqual([]);
    });

    it("plan kapısı atarsa: plan_blocked, çağrı yok", async () => {
      const planGate: PlanGate = {
        check: async () => {
          throw new Error("beklenmeyen");
        },
      };
      const out = await searchLive(db, text, actor, deps({ planGate }));
      expect(out).toMatchObject({ status: "plan_blocked", planReason: "account_error" });
      expect(fetched).toEqual([]);
    });

    it("varsayılan çalışma zamanı: plan, SerpApi hesap ucundan (sentetik) okunur; arama kredi olarak sayılmaz", async () => {
      const fetchImpl = serve();
      const out = await searchLive(db, text, actor, {
        env: ENV,
        fetch: fetchImpl,
        flight: memoryFlight(),
        budget: deps().budget,
      });
      expect(out.status).toBe("ok");
      expect(fetched).toEqual(["account", "search"]);
      expect(settled).toEqual([{ operation: "search", attempts: 1 }]);
    });
  });

  describe("kredi sınırları", () => {
    it("başarılı arama: 1 kredi, api_usage satırı içeriksiz ve arama olarak ayrı işlem", async () => {
      const out = await searchLive(db, text, actor, deps());
      expect(out.status).toBe("ok");
      expect(out.page?.products).toHaveLength(10);
      expect(fetched).toEqual(["search"]);
      expect(reserved).toEqual([{ operation: "search", subject: "user:7" }]);
      expect(settled).toEqual([{ operation: "search", attempts: 1 }]);
      expect(inserted).toHaveLength(1);
      const [row] = inserted[0] ?? [];
      expect(row).toMatchObject({
        sessionId: null,
        userId: 7,
        operation: "live_shopping_search",
        modelVersion: "serpapi:google_shopping",
        units: 1,
        costMicros: 0,
        cacheHit: false,
      });
      expect(typeof row?.latencyMs).toBe("number");
      // kayıt içeriksizdir: sorgu, başlık, mağaza, belirteç yok
      const serialized = JSON.stringify(inserted);
      for (const secret of ["kulaklık", "Ornek", "SYNTHTOKEN", KEY]) {
        expect(serialized).not.toContain(secret);
      }
    });

    it("ürün detayı AYRI işlem ve ayrı kredi: live_shopping_resolve", async () => {
      const search = await searchLive(db, text, actor, deps());
      const product = search.page?.products[0] as LiveProduct;
      const listed = product.offers[0] as LiveListedOffer;
      const out = await resolveLive(
        db,
        { productId: product.id, handle: listed.handle as never },
        actor,
        deps(),
      );
      expect(out.status).toBe("ok");
      expect(out.offers?.offers).toHaveLength(3);
      expect(fetched).toEqual(["search", "immersive"]);
      expect(reserved.map((r) => r.operation)).toEqual(["search", "resolve"]);
      expect(settled.map((s) => s.operation)).toEqual(["search", "resolve"]);
      expect(inserted.map((rows) => rows[0]?.operation)).toEqual([
        "live_shopping_search",
        "live_shopping_resolve",
      ]);
    });

    it("her pencere dolunca çağrı YAPILMAZ ve neden bildirilir", async () => {
      const cases: [string, Partial<LiveLimits>][] = [
        ["system_month", { monthly: 0 }],
        ["system_day", { daily: 0 }],
        ["system_hour", { hourly: 0 }],
        ["user_hour", { userHour: { search: 0, resolve: 0 } }],
        ["user_day", { userDay: { search: 0, resolve: 0 } }],
      ];
      for (const [denial, over] of cases) {
        const limits: LiveLimits = { ...LIVE_LIMIT_DEFAULTS, ...over };
        const out = await searchLive(db, text, actor, deps({ limits }));
        expect(out, denial).toMatchObject({ status: "limited", denial, page: null });
      }
      expect(fetched).toEqual([]);
      expect(settled).toEqual([]);
      expect(inserted).toEqual([]);
    });

    it("Redis erişilemezse (bütçe) çağrı YAPILMAZ: unavailable", async () => {
      redis.failing = true;
      const out = await searchLive(db, text, actor, deps());
      expect(out).toMatchObject({ status: "unavailable", page: null });
      expect(fetched).toEqual([]);
      expect(inserted).toEqual([]);
    });

    it("Redis erişilemezse (kilit) çağrı YAPILMAZ ve bütçe ayrılmaz", async () => {
      const flight: WebSearchFlight = {
        acquire: async () => {
          throw new RedisUnavailableError("kilit");
        },
        release: async () => undefined,
      };
      const out = await searchLive(db, text, actor, deps({ flight }));
      expect(out.status).toBe("unavailable");
      expect(fetched).toEqual([]);
      expect(reserved).toEqual([]);
    });

    it("biçimsiz Redis bütçe yanıtı izin sayılmaz", async () => {
      redis.forcedReply = 0;
      const out = await searchLive(db, text, actor, deps());
      expect(out.status).toBe("unavailable");
      expect(fetched).toEqual([]);
    });

    it("beklenmeyen bütçe hatası: error, çağrı yok, kilit bırakılır", async () => {
      const flight = memoryFlight();
      const budget = {
        reserve: async () => {
          throw new Error("bug");
        },
        settle: async () => undefined,
      };
      const out = await searchLive(db, text, actor, deps({ flight, budget }));
      expect(out.status).toBe("error");
      expect(fetched).toEqual([]);
      expect(flight.held.size).toBe(0);
    });

    it("kilit başkasındaysa: busy, çağrı yok, bütçe ayrılmaz", async () => {
      const flight: WebSearchFlight = {
        acquire: async () => false,
        release: async () => undefined,
      };
      const out = await searchLive(db, text, actor, deps({ flight }));
      expect(out.status).toBe("busy");
      expect(fetched).toEqual([]);
      expect(reserved).toEqual([]);
    });
  });

  describe("eş zamanlı çağrılar", () => {
    it("30 farklı sorgu, sistem saat tavanı 5: SerpApi'ye TAM 5 istek gider", async () => {
      const limits: LiveLimits = {
        ...LIVE_LIMIT_DEFAULTS,
        daily: 100,
        hourly: 5,
        userHour: { search: 100, resolve: 100 },
        userDay: { search: 100, resolve: 100 },
      };
      const shared = deps({ limits });
      const results = await Promise.all(
        Array.from({ length: 30 }, (_, i) =>
          searchLive(
            db,
            { kind: "text", text: `kablosuz kulaklık model ${i}` },
            { userId: i + 1, ip: null },
            shared,
          ),
        ),
      );
      expect(results.filter((r) => r.status === "ok")).toHaveLength(5);
      expect(
        results.filter((r) => r.status === "limited" && r.denial === "system_hour"),
      ).toHaveLength(25);
      expect(fetched.filter((k) => k === "search")).toHaveLength(5);
      expect(inserted).toHaveLength(5);
    });

    it("aynı kullanıcı aynı sorguyu 10 kez eş zamanlı gönderirse TEK istek gider", async () => {
      const shared = deps();
      const results = await Promise.all(
        Array.from({ length: 10 }, () => searchLive(db, text, actor, shared)),
      );
      expect(results.filter((r) => r.status === "ok")).toHaveLength(1);
      expect(results.filter((r) => r.status === "busy")).toHaveLength(9);
      expect(fetched.filter((k) => k === "search")).toHaveLength(1);
      expect(reserved).toHaveLength(1);
    });

    it("kullanıcı saatlik arama sınırı (3): 4. arama reddedilir, detay hâlâ serbest", async () => {
      const shared = deps();
      const out: string[] = [];
      for (let i = 0; i < 4; i++) {
        const r = await searchLive(
          db,
          { kind: "text", text: `kablosuz kulaklık ${i}` },
          actor,
          shared,
        );
        out.push(r.status === "limited" ? `${r.status}:${r.denial}` : r.status);
      }
      expect(out).toEqual(["ok", "ok", "ok", "limited:user_hour"]);
      expect(fetched).toEqual(["search", "search", "search"]);
      // detay çağrısı ayrı kredi türü
      const first = await searchLive(db, text, { userId: 99, ip: null }, shared);
      const product = first.page?.products[0] as LiveProduct;
      const resolved = await resolveLive(
        db,
        { productId: product.id, handle: product.offers[0]?.handle as never },
        actor,
        shared,
      );
      expect(resolved.status).toBe("ok");
    });
  });

  describe("sağlayıcı hataları ve kesinleştirme", () => {
    it("sağlayıcı 429: limited, kredi SAYILIR (settle 1), kullanım kaydı yazılır", async () => {
      const provider = createSerpApiProvider({ apiKey: KEY, fetch: serve(429) });
      const out = await searchLive(db, text, actor, deps({ provider }));
      expect(out).toMatchObject({ status: "limited", denial: null, page: null });
      expect(settled).toEqual([{ operation: "search", attempts: 1 }]);
      expect(inserted).toHaveLength(1);
    });

    it("sağlayıcı 500/401: error, kredi sayılır, kayıt yazılır", async () => {
      for (const status of [500, 401]) {
        inserted = [];
        settled = [];
        const provider = createSerpApiProvider({ apiKey: KEY, fetch: serve(status) });
        const out = await searchLive(
          db,
          { kind: "text", text: `kulaklık ${status}` },
          actor,
          deps({ provider }),
        );
        expect(out.status, String(status)).toBe("error");
        expect(settled).toEqual([{ operation: "search", attempts: 1 }]);
        expect(inserted).toHaveLength(1);
      }
    });

    it("ağa hiç çıkılmadıysa (geçersiz istek) kredi İADE edilir ve kayıt yazılmaz", async () => {
      const provider = createSerpApiProvider({
        client: {
          search: async () => {
            throw new SerpApiError("invalid_request");
          },
          immersive: async () => {
            throw new SerpApiError("invalid_request");
          },
          account: async () => {
            throw new Error("kullanılmaz");
          },
        },
      });
      const out = await searchLive(db, text, actor, deps({ provider }));
      expect(out.status).toBe("error");
      expect(settled).toEqual([{ operation: "search", attempts: 0 }]);
      expect(inserted).toEqual([]);
      // iade edildi: sayaçlar sıfır
      expect([...redis.store.values()].every((v) => v === 0)).toBe(true);
    });

    it("kesinleştirme Redis hatası sonucu bozmaz; kullanım kaydı yine yazılır", async () => {
      const budget = {
        reserve: deps().budget.reserve,
        settle: async () => {
          throw new RedisUnavailableError("kesinleştirme");
        },
      };
      const out = await searchLive(db, text, actor, deps({ budget }));
      expect(out.status).toBe("ok");
      expect(inserted).toHaveLength(1);
    });

    it("api_usage geçici DB hatasında bir kez daha dener; iki kez başarısızsa fırlatmaz", async () => {
      insertFailures = 1;
      expect((await searchLive(db, text, actor, deps())).status).toBe("ok");
      expect(inserted).toHaveLength(1);

      inserted = [];
      insertFailures = 2;
      const out = await searchLive(
        db,
        { kind: "text", text: "kablosuz kulaklık 2" },
        actor,
        deps(),
      );
      expect(out.status).toBe("ok");
      expect(inserted).toEqual([]);
    });
  });

  describe("kalıcı katalog yok", () => {
    it("DB'ye yalnızca api_usage yazılır: tek insert, içeriksiz", async () => {
      const calls: unknown[] = [];
      const spyDb = {
        insert: (table: unknown) => {
          calls.push(table);
          return { values: async () => undefined };
        },
      } as never;
      await searchLive(spyDb, text, actor, deps());
      expect(calls).toHaveLength(1);
    });
  });
});
