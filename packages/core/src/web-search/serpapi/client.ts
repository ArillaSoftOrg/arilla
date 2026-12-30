/**
 * SerpApi HTTP istemcisi (docs/decisions/0322, Faz A). Yalnızca VERİ çeker.
 *
 * Bilinçli olarak YOKTUR: bayrak/ortam okuma, Redis, DB, çağrı sayacı, `api_usage`, bütçe, kişi limiti.
 * Bunlar orkestratörün (Faz B) işidir; bu istemci enjekte `fetch` ve açık `apiKey` ile çalışır, testler
 * ağ kullanmaz. Tek deneme, yeniden deneme yok (kullanıcı bekler, kredi katlanmaz).
 *
 * Gizlilik: API anahtarı sorgu dizesindedir (SerpApi böyle ister). Hata nesneleri YALNIZ sabit kod
 * taşır: adres, anahtar, sorgu, yanıt gövdesi ya da özgün hata (`cause`) hataya girmez. `redirect: "error"`
 * anahtarın başka bir ana makineye taşınmasını engeller.
 */
import type { LiveRequestOptions, LiveResolveHandle } from "../live-types.ts";

export const SERPAPI_SEARCH_URL = "https://serpapi.com/search.json";
export const SERPAPI_ACCOUNT_URL = "https://serpapi.com/account.json";

/** Türkiye pazarı: ülke, dil, alan adı ve konum (prototipte doğrulanan değerler). */
export const SERPAPI_TR_PARAMS = {
  gl: "tr",
  hl: "tr",
  google_domain: "google.com.tr",
  location: "Istanbul, Istanbul, Turkey",
} as const;

/**
 * İşlem başına süre sınırları (karar 0322 eki, gerçek E2E 2026-12-22). SerpApi'nin kendi süresi 0,5-3 sn; ama
 * Windows geliştirme ortamında Node'un SOĞUK `fetch`'i (süreçteki ilk TLS bağlantısı) 1-8 sn sürdü ve 8 sn'lik tek sınır
 * iki gerçek çağrıyı (arama ve ürün çözümleme) kesti. Zaman aşımında istek yeniden DENENMEZ: kredi zaten sayılır.
 * Üst sınır, tek-uçuş kilidinin ömründen (`LIVE_FLIGHT_TTL_MS`) küçük kalmalıdır (testle kilitli).
 */
export const SERPAPI_SEARCH_TIMEOUT_MS = 12_000;
export const SERPAPI_RESOLVE_TIMEOUT_MS = 15_000;
/** `site:` organik araması üretimde 12 sn'i aştı (30 Aralık, Sahibinden); ayrı ve daha uzun sınır. */
export const SERPAPI_ORGANIC_TIMEOUT_MS = 18_000;
export const SERPAPI_ACCOUNT_TIMEOUT_MS = 10_000;
/** @deprecated Yalnız geriye uyum; işlem başına sabitleri kullan. */
export const SERPAPI_TIMEOUT_MS = SERPAPI_SEARCH_TIMEOUT_MS;
/** Ölçülen yanıtlar 0,3-0,7 MB; bunun çok üstü beklenmeyen biçimdir. */
export const SERPAPI_MAX_RESPONSE_CHARS = 4_000_000;
export const SERPAPI_MAX_QUERY_CHARS = 200;

export type SerpApiErrorCode =
  | "invalid_request"
  | "auth"
  | "rate_limited"
  | "timeout"
  | "network"
  | "http"
  | "bad_json"
  | "too_large"
  | "upstream";

/** Mesaj yalnız sabit kod (+ HTTP durumu) taşır. */
export class SerpApiError extends Error {
  readonly code: SerpApiErrorCode;
  readonly status: number | null;

  constructor(code: SerpApiErrorCode, status: number | null = null) {
    super(status === null ? `serpapi:${code}` : `serpapi:${code}:${status}`);
    this.name = "SerpApiError";
    this.code = code;
    this.status = status;
  }
}

export interface SerpApiRawResponse {
  json: Record<string, unknown>;
  wallMs: number;
  status: number;
}

export interface SerpApiAccount {
  planName: string | null;
  perMonth: number | null;
  left: number | null;
  usedThisMonth: number | null;
  usedThisHour: number | null;
  hourlyLimit: number | null;
}

export interface SerpApiClientOptions {
  apiKey: string;
  fetch?: typeof fetch;
  /** Verilirse üç işlemin de varsayılan sınırını geçersiz kılar (testler). */
  timeoutMs?: number;
  /** Testler için ölçüm saati. */
  now?: () => number;
}

export interface SerpApiClient {
  search(query: string, options?: LiveRequestOptions): Promise<SerpApiRawResponse>;
  /** Organik Google araması (karar 0342: ikinci el ilanları). */
  organic?(query: string, options?: LiveRequestOptions): Promise<SerpApiRawResponse>;
  /** Ürünün satıcı tekliflerini çözer (`google_immersive_product`). Tutamaç sağlayıcıdan gelir. */
  immersive(handle: LiveResolveHandle, options?: LiveRequestOptions): Promise<SerpApiRawResponse>;
  /** Ücretsiz hesap görünümü (arama olarak SAYILMAZ); plan ve kalan kota için. */
  account(options?: LiveRequestOptions): Promise<SerpApiAccount>;
}

const API_KEY_SHAPE = /^[A-Za-z0-9_-]{16,128}$/;
const IMMERSIVE_ENGINE = "google_immersive_product";
const TOKEN_SHAPE = /^[A-Za-z0-9_\-=.]{8,8192}$/;
/** SerpApi, sonuç bulunamayınca HTTP 200 + bu `error` metnini döner; hata değil boş sonuçtur. */
const NO_RESULTS_ERROR = /hasn['’]t returned any results/i;
// biome-ignore lint/suspicious/noControlCharactersInRegex: kontrol karakterli sorgu reddedilir.
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** `immersive` tutamacı yalnız bu iki alanı taşıyabilir; başka alan sağlayıcıya GİTMEZ. */
export function immersiveParams(handle: LiveResolveHandle): { engine: string; page_token: string } {
  const raw = handle.reveal();
  const token = raw.page_token;
  if (raw.engine !== IMMERSIVE_ENGINE || typeof token !== "string" || !TOKEN_SHAPE.test(token)) {
    throw new SerpApiError("invalid_request");
  }
  return { engine: IMMERSIVE_ENGINE, page_token: token };
}

function finiteInt(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

export function createSerpApiClient(options: SerpApiClientOptions): SerpApiClient {
  if (typeof options.apiKey !== "string" || !API_KEY_SHAPE.test(options.apiKey)) {
    throw new SerpApiError("invalid_request");
  }
  const apiKey = options.apiKey;
  const doFetch = options.fetch ?? fetch;
  const now = options.now ?? (() => performance.now());

  async function request(
    endpoint: string,
    params: Readonly<Record<string, string>>,
    requestOptions: LiveRequestOptions | undefined,
    timeoutMs: number,
  ): Promise<{ json: Record<string, unknown>; wallMs: number; status: number }> {
    const url = new URL(endpoint);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    url.searchParams.set("api_key", apiKey);

    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = requestOptions?.signal
      ? AbortSignal.any([timeout, requestOptions.signal])
      : timeout;
    const startedAt = now();
    let response: Response;
    try {
      response = await doFetch(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        redirect: "error",
        signal,
      });
    } catch (error) {
      const name = (error as { name?: unknown } | null)?.name;
      throw new SerpApiError(
        name === "AbortError" || name === "TimeoutError" ? "timeout" : "network",
      );
    }

    const status = response.status;
    let text: string;
    try {
      text = await response.text();
    } catch (error) {
      const name = (error as { name?: unknown } | null)?.name;
      throw new SerpApiError(
        name === "AbortError" || name === "TimeoutError" ? "timeout" : "network",
      );
    }
    const wallMs = Math.round(now() - startedAt);
    if (text.length > SERPAPI_MAX_RESPONSE_CHARS) throw new SerpApiError("too_large", status);

    if (status === 401 || status === 403) throw new SerpApiError("auth", status);
    if (status === 429) throw new SerpApiError("rate_limited", status);

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Hata sayfası/gövde: içerik hataya girmez.
      throw new SerpApiError(status >= 400 ? "http" : "bad_json", status);
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new SerpApiError("bad_json", status);
    }
    const json = parsed as Record<string, unknown>;

    if (typeof json.error === "string" && json.error.length > 0) {
      if (status === 200 && NO_RESULTS_ERROR.test(json.error)) return { json, wallMs, status };
      throw new SerpApiError(status >= 400 ? "http" : "upstream", status);
    }
    if (status >= 400) throw new SerpApiError("http", status);
    const metadata = json.search_metadata as { status?: unknown } | undefined;
    if (metadata && typeof metadata.status === "string" && metadata.status !== "Success") {
      throw new SerpApiError("upstream", status);
    }
    return { json, wallMs, status };
  }

  return {
    async search(query, requestOptions) {
      const q = typeof query === "string" ? query.trim() : "";
      if (q.length < 2 || q.length > SERPAPI_MAX_QUERY_CHARS || CONTROL_CHARS.test(q)) {
        throw new SerpApiError("invalid_request");
      }
      return request(
        SERPAPI_SEARCH_URL,
        { engine: "google_shopping", q, ...SERPAPI_TR_PARAMS },
        requestOptions,
        options.timeoutMs ?? SERPAPI_SEARCH_TIMEOUT_MS,
      );
    },

    async organic(query, requestOptions) {
      const q = typeof query === "string" ? query.trim() : "";
      if (q.length < 2 || q.length > SERPAPI_MAX_QUERY_CHARS || CONTROL_CHARS.test(q)) {
        throw new SerpApiError("invalid_request");
      }
      const { location: _location, ...market } = SERPAPI_TR_PARAMS;
      return request(
        SERPAPI_SEARCH_URL,
        { engine: "google", q, ...market },
        requestOptions,
        options.timeoutMs ?? SERPAPI_ORGANIC_TIMEOUT_MS,
      );
    },

    async immersive(handle, requestOptions) {
      return request(
        SERPAPI_SEARCH_URL,
        immersiveParams(handle),
        requestOptions,
        options.timeoutMs ?? SERPAPI_RESOLVE_TIMEOUT_MS,
      );
    },

    async account(requestOptions) {
      const { json } = await request(
        SERPAPI_ACCOUNT_URL,
        {},
        requestOptions,
        options.timeoutMs ?? SERPAPI_ACCOUNT_TIMEOUT_MS,
      );
      const left = finiteInt(json.total_searches_left) ?? finiteInt(json.plan_searches_left);
      return {
        planName: typeof json.plan_name === "string" ? json.plan_name.slice(0, 60) : null,
        perMonth: finiteInt(json.searches_per_month),
        left,
        usedThisMonth: finiteInt(json.this_month_usage),
        usedThisHour: finiteInt(json.this_hour_searches),
        hourlyLimit: finiteInt(json.account_rate_limit_per_hour),
      };
    },
  };
}
