import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { LIVE_FLIGHT_TTL_MS } from "../live-config.ts";
import { LiveResolveHandle } from "../live-types.ts";
import {
  createSerpApiClient,
  immersiveParams,
  SERPAPI_ACCOUNT_TIMEOUT_MS,
  SERPAPI_ACCOUNT_URL,
  SERPAPI_ORGANIC_TIMEOUT_MS,
  SERPAPI_RESOLVE_TIMEOUT_MS,
  SERPAPI_SEARCH_TIMEOUT_MS,
  SERPAPI_SEARCH_URL,
  SerpApiError,
} from "./client.ts";

const KEY = "SENTETIKANAHTAR0123456789abcdef";

const fixture = (name: string): string =>
  readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), "utf8");

type FetchArgs = [URL | string, RequestInit | undefined];

function fakeFetch(
  responder: (url: URL, init: RequestInit | undefined) => Response | Promise<Response>,
) {
  const calls: FetchArgs[] = [];
  const impl = (async (input: URL | string, init?: RequestInit) => {
    calls.push([input, init]);
    return responder(new URL(String(input)), init);
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const json = (body: unknown, status = 200): Response =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const handle = (params: Record<string, string> = {}) =>
  new LiveResolveHandle({
    engine: "google_immersive_product",
    page_token: "SYNTHTOKEN_0001",
    ...params,
  });

const codeOf = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(SerpApiError);
    return (error as SerpApiError).code;
  }
  throw new Error("hata bekleniyordu");
};

describe("createSerpApiClient", () => {
  it("geçersiz anahtar biçimini reddeder (anahtar hata mesajına girmez)", () => {
    for (const bad of ["", "kisa", "bosluk iceren anahtar 1234567890", "x".repeat(200)]) {
      expect(() => createSerpApiClient({ apiKey: bad })).toThrow(SerpApiError);
      try {
        createSerpApiClient({ apiKey: bad });
      } catch (error) {
        expect((error as Error).message).toBe("serpapi:invalid_request");
      }
    }
  });

  it("arama: Türkiye parametreleri, google_shopping motoru ve anahtar; yönlendirme kapalı", async () => {
    const { impl, calls } = fakeFetch(() => json(JSON.parse(fixture("shopping-tr.json"))));
    const client = createSerpApiClient({ apiKey: KEY, fetch: impl });
    const result = await client.search("  kablosuz kulaklık  ");
    expect(result.status).toBe(200);
    expect(Object.keys(result.json)).toContain("shopping_results");
    expect(calls).toHaveLength(1);
    const [rawUrl, init] = calls[0] as FetchArgs;
    const url = new URL(String(rawUrl));
    expect(`${url.origin}${url.pathname}`).toBe(SERPAPI_SEARCH_URL);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      engine: "google_shopping",
      q: "kablosuz kulaklık",
      gl: "tr",
      hl: "tr",
      google_domain: "google.com.tr",
      location: "Istanbul, Istanbul, Turkey",
      api_key: KEY,
    });
    expect(init?.redirect).toBe("error");
    expect(init?.method).toBe("GET");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("geçersiz sorguyu ağa gitmeden reddeder", async () => {
    const { impl, calls } = fakeFetch(() => json({}));
    const client = createSerpApiClient({ apiKey: KEY, fetch: impl });
    for (const q of ["", " ", "a", "x".repeat(201), "iki\nsatir", "nul\u0000"]) {
      expect(await codeOf(client.search(q))).toBe("invalid_request");
    }
    expect(calls).toHaveLength(0);
  });

  it("HTTP durumlarını sabit kodlara eşler", async () => {
    const cases: [number, string][] = [
      [401, "auth"],
      [403, "auth"],
      [429, "rate_limited"],
      [500, "http"],
      [503, "http"],
      [400, "http"],
    ];
    for (const [status, code] of cases) {
      const client = createSerpApiClient({
        apiKey: KEY,
        fetch: fakeFetch(() => json({ error: "ham sunucu metni" }, status)).impl,
      });
      expect(await codeOf(client.search("kulaklık"))).toBe(code);
    }
  });

  it("200 + error alanı upstream; ham hata metni hataya girmez", async () => {
    const client = createSerpApiClient({
      apiKey: KEY,
      fetch: fakeFetch(() => json({ error: `Invalid API key. Your key: ${KEY}` })).impl,
    });
    try {
      await client.search("kulaklık");
      throw new Error("hata bekleniyordu");
    } catch (error) {
      expect(error).toBeInstanceOf(SerpApiError);
      expect((error as SerpApiError).code).toBe("upstream");
      expect((error as Error).message).toBe("serpapi:upstream:200");
      expect(String((error as Error).stack)).not.toContain(KEY);
    }
  });

  it("'sonuç yok' hatası HTTP 200'de boş sonuç olarak döner (hata değil)", async () => {
    const client = createSerpApiClient({
      apiKey: KEY,
      fetch: fakeFetch(() => json(JSON.parse(fixture("error-no-results.json")))).impl,
    });
    const result = await client.search("hicbirseybulunamaz");
    expect(result.json.error).toMatch(/hasn't returned any results/);
  });

  it("search_metadata.status Success değilse upstream", async () => {
    const client = createSerpApiClient({
      apiKey: KEY,
      fetch: fakeFetch(() => json({ search_metadata: { status: "Error" } })).impl,
    });
    expect(await codeOf(client.search("kulaklık"))).toBe("upstream");
  });

  it("bozuk JSON, dizi gövde ve aşırı büyük gövde", async () => {
    const run = (body: string, status = 200) =>
      createSerpApiClient({ apiKey: KEY, fetch: fakeFetch(() => json(body, status)).impl }).search(
        "kulaklık",
      );
    expect(await codeOf(run("<html>hata</html>"))).toBe("bad_json");
    expect(await codeOf(run("<html>hata</html>", 502))).toBe("http");
    expect(await codeOf(run("[1,2]"))).toBe("bad_json");
    expect(await codeOf(run("null"))).toBe("bad_json");
    expect(await codeOf(run(`{"a":"${"x".repeat(4_000_001)}"}`))).toBe("too_large");
  });

  it("zaman aşımı ve ağ hatası: sabit kod, özgün hata (anahtarlı adres) sızmaz", async () => {
    const hang = fakeFetch(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    const slow = createSerpApiClient({ apiKey: KEY, fetch: hang.impl, timeoutMs: 20 });
    expect(await codeOf(slow.search("kulaklık"))).toBe("timeout");

    const leaky = fakeFetch(() => {
      throw new TypeError(`fetch failed: https://serpapi.com/search.json?api_key=${KEY}`);
    });
    const client = createSerpApiClient({ apiKey: KEY, fetch: leaky.impl });
    try {
      await client.search("kulaklık");
      throw new Error("hata bekleniyordu");
    } catch (error) {
      expect((error as SerpApiError).code).toBe("network");
      expect((error as Error).message).toBe("serpapi:network");
      expect((error as { cause?: unknown }).cause).toBeUndefined();
      expect(String((error as Error).stack)).not.toContain(KEY);
    }
  });

  it("çağıranın iptal sinyali uygulanır", async () => {
    const controller = new AbortController();
    const hang = fakeFetch(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    const client = createSerpApiClient({ apiKey: KEY, fetch: hang.impl, timeoutMs: 5_000 });
    const pending = client.search("kulaklık", { signal: controller.signal });
    controller.abort();
    expect(await codeOf(pending)).toBe("timeout");
  });

  it("tek deneme: hata sonrası yeniden deneme yapılmaz", async () => {
    const spy = vi.fn(() => json({ error: "x" }, 500));
    const { impl } = fakeFetch(spy);
    await codeOf(createSerpApiClient({ apiKey: KEY, fetch: impl }).search("kulaklık"));
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("immersive", () => {
  it("yalnız engine ve page_token gönderir (+ anahtar); başka parametre sızmaz", async () => {
    const { impl, calls } = fakeFetch(() =>
      json(JSON.parse(fixture("immersive-multi-store.json"))),
    );
    const client = createSerpApiClient({ apiKey: KEY, fetch: impl });
    await client.immersive(handle({ extra: "1", api_key: "SIZMAMALI", gl: "us" }));
    const url = new URL(String((calls[0] as FetchArgs)[0]));
    expect(`${url.origin}${url.pathname}`).toBe(SERPAPI_SEARCH_URL);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      engine: "google_immersive_product",
      page_token: "SYNTHTOKEN_0001",
      api_key: KEY,
    });
  });

  it("yanlış motor ya da geçersiz belirteç ağa gitmeden reddedilir", async () => {
    const { impl, calls } = fakeFetch(() => json({}));
    const client = createSerpApiClient({ apiKey: KEY, fetch: impl });
    for (const bad of [
      new LiveResolveHandle({ engine: "google", page_token: "SYNTHTOKEN_0001" }),
      new LiveResolveHandle({ engine: "google_immersive_product" }),
      new LiveResolveHandle({ engine: "google_immersive_product", page_token: "kisa" }),
      new LiveResolveHandle({
        engine: "google_immersive_product",
        page_token: "bosluk var &x=1 .....",
      }),
      new LiveResolveHandle({ engine: "google_immersive_product", page_token: "A".repeat(8193) }),
    ]) {
      expect(await codeOf(client.immersive(bad))).toBe("invalid_request");
    }
    expect(calls).toHaveLength(0);
  });

  it("immersiveParams belirteci aynen döner", () => {
    expect(immersiveParams(handle())).toEqual({
      engine: "google_immersive_product",
      page_token: "SYNTHTOKEN_0001",
    });
  });
});

describe("account", () => {
  it("plan ve kalan kotayı okur (arama değil, hesap ucu)", async () => {
    const { impl, calls } = fakeFetch(() => json(JSON.parse(fixture("account-free.json"))));
    const account = await createSerpApiClient({ apiKey: KEY, fetch: impl }).account();
    expect(account).toEqual({
      planName: "Free Plan",
      perMonth: 250,
      left: 240,
      usedThisMonth: 10,
      usedThisHour: 2,
      hourlyLimit: 50,
    });
    const url = new URL(String((calls[0] as FetchArgs)[0]));
    expect(`${url.origin}${url.pathname}`).toBe(SERPAPI_ACCOUNT_URL);
    expect([...url.searchParams.keys()]).toEqual(["api_key"]);
  });

  it("eksik/geçersiz alanlar null kalır, uydurulmaz", async () => {
    const client = createSerpApiClient({
      apiKey: KEY,
      fetch: fakeFetch(() =>
        json({ plan_name: 5, searches_per_month: "250", total_searches_left: -1 }),
      ).impl,
    });
    expect(await client.account()).toEqual({
      planName: null,
      perMonth: null,
      left: null,
      usedThisMonth: null,
      usedThisHour: null,
      hourlyLimit: null,
    });
  });

  it("yanlış anahtar auth hatası verir", async () => {
    const client = createSerpApiClient({
      apiKey: KEY,
      fetch: fakeFetch(() => json({ error: "Invalid API key" }, 401)).impl,
    });
    expect(await codeOf(client.account())).toBe("auth");
  });

  describe("işlem başına süre sınırları (gerçek E2E: soğuk bağlantı 8 sn'i aştı)", () => {
    it("arama 12 sn, ürün çözümleme 15 sn, hesap 10 sn; hepsi 15 sn'i aşmaz", () => {
      expect(SERPAPI_SEARCH_TIMEOUT_MS).toBe(12_000);
      expect(SERPAPI_RESOLVE_TIMEOUT_MS).toBe(15_000);
      expect(SERPAPI_ACCOUNT_TIMEOUT_MS).toBe(10_000);
      for (const ms of [
        SERPAPI_SEARCH_TIMEOUT_MS,
        SERPAPI_RESOLVE_TIMEOUT_MS,
        SERPAPI_ACCOUNT_TIMEOUT_MS,
      ]) {
        expect(ms).toBeGreaterThan(8_000);
        expect(ms).toBeLessThanOrEqual(15_000);
      }
    });

    it("tek-uçuş kilidi en uzun sınırdan uzun yaşar (süre dolmadan ikinci çağrı başlamaz)", () => {
      expect(LIVE_FLIGHT_TTL_MS).toBeGreaterThan(
        Math.max(SERPAPI_SEARCH_TIMEOUT_MS, SERPAPI_RESOLVE_TIMEOUT_MS, SERPAPI_ORGANIC_TIMEOUT_MS),
      );
    });

    it("her işlem kendi sınırını AbortSignal'e verir", async () => {
      const spy = vi.spyOn(AbortSignal, "timeout");
      try {
        const ok = (url: URL) =>
          json(
            JSON.parse(
              fixture(url.pathname === "/account.json" ? "account-free.json" : "shopping-tr.json"),
            ),
          );
        const c = createSerpApiClient({ apiKey: KEY, fetch: fakeFetch(ok).impl });
        await c.search("kulaklık");
        await c.immersive(handle());
        await c.account();
        expect(spy.mock.calls.map((call) => call[0])).toEqual([12_000, 15_000, 10_000]);
      } finally {
        spy.mockRestore();
      }
    });

    it("zaman aşımında yeniden DENEMEZ (kredi tek çağrıyla sınırlı)", async () => {
      const calls = vi.fn();
      const hang = fakeFetch(
        (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            calls();
            init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
          }),
      );
      const client = createSerpApiClient({ apiKey: KEY, fetch: hang.impl, timeoutMs: 20 });
      expect(await codeOf(client.search("kulaklık"))).toBe("timeout");
      expect(await codeOf(client.immersive(handle()))).toBe("timeout");
      expect(calls).toHaveBeenCalledTimes(2);
    });
  });
});
