/**
 * Gemini metin istemcisi — resmi Interactions API, dogrudan HTTP
 * (docs/decisions/0059). Jina istemcisiyle ayni desen: SDK yok, `fetch`
 * enjekte edilebilir, testler ag kullanmaz.
 *
 * - Uc nokta: kararli `POST https://generativelanguage.googleapis.com/v1/interactions`
 *   (v1beta degil; Interactions API v1'de genel kullanimda).
 * - Anahtar yalnizca `x-goog-api-key` basliginda gider; govdede ya da adreste yok.
 * - `store: false`: Google varsayilan olarak etkilesimi saklar; saklatmayiz.
 * - Yapilandirilmis cikti: `response_format` (`application/json` + JSON Schema).
 * - `generation_config.thinking_level: "minimal"`: kucuk, kapali uclu bir
 *   siniflandirma; dusunme cikti fiyatiyla ucretlenir. `temperature`
 *   gonderilmez (v1 `generation_config` alanlari arasinda yok).
 * - Yalnizca `status: "completed"` kabul edilir. `max_output_tokens`'a takilan
 *   yanit `incomplete` doner ve reddedilir: kesik cikti asla kabul edilmez.
 *
 * Yeniden deneme yalnizca 429, 5xx, zaman asimi ve ag hatasinda; toplam
 * deneme `MAX_ATTEMPTS` ile sinirli. Diger 4xx hemen biter.
 */
import {
  EMPTY_USAGE,
  type LlmCall,
  type LlmCallOptions,
  type LlmClient,
  LlmError,
  type LlmJsonRequest,
  type LlmJsonResult,
  type LlmUsage,
} from "./client.ts";
import { GEMINI_MODEL } from "./model.ts";

/** Incelenen kod sabiti (`model.ts`); kullanici ya da ortam degistiremez. */
export { GEMINI_MODEL };

/**
 * Karar 0403: 13+ kullanici kitlesi icin acik filtre (2.5+ modellerde varsayilan kapali). Alisveris
 * sorgulari (bicak, ic giyim vb.) bosuna engellenmesin diye yalniz cinsel icerik orta esiktedir.
 * Engellenen istek HTTP 400 doner ve mevcut hata yoluyla modelsiz sonuca duser.
 */
export const GEMINI_SAFETY_SETTINGS = [
  { type: "sexually_explicit", threshold: "block_medium_and_above" },
  { type: "hate_speech", threshold: "block_only_high" },
  { type: "harassment", threshold: "block_only_high" },
  { type: "dangerous_content", threshold: "block_only_high" },
] as const;

export const GEMINI_INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1/interactions";
/** Yorum kucuk bir siniflandirma; en dusuk belgelenmis dusunme seviyesi. */
export const GEMINI_THINKING_LEVEL = "minimal";

export const GEMINI_TIMEOUT_MS = 15_000;
/** Ilk deneme + en fazla iki yeniden deneme. */
export const GEMINI_MAX_ATTEMPTS = 3;
const BACKOFF_BASE_MS = 500;
/** `Retry-After` bundan uzunsa beklenmez; toplu isin sure butcesi korunur. */
const MAX_RETRY_WAIT_MS = 10_000;
const DEFAULT_MAX_OUTPUT_TOKENS = 1024;

/**
 * v1 Interaction `status` degerleri; yalnizca bunlar hataya yazilir.
 * `completed` disindaki her deger (ozellikle `incomplete`) reddedilir.
 */
const KNOWN_STATUSES = new Set([
  "in_progress",
  "requires_action",
  "completed",
  "failed",
  "cancelled",
  "incomplete",
]);

export interface GeminiClientOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxAttempts?: number;
  sleep?: (ms: number) => Promise<void>;
  /** [0, 1); jitter icin. */
  random?: () => number;
  /** Yalniz kod icinden (arastirma kosusu, karar 0273); ortamdan okunmaz. */
  model?: string;
  thinkingLevel?: "minimal" | "low" | "medium";
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function tokenCount(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

function parseUsage(raw: unknown): LlmUsage {
  if (!isRecord(raw)) return { ...EMPTY_USAGE };
  return {
    inputTokens: tokenCount(raw.total_input_tokens),
    outputTokens: tokenCount(raw.total_output_tokens),
    thoughtTokens: tokenCount(raw.total_thought_tokens),
    totalTokens: tokenCount(raw.total_tokens),
  };
}

/** Saniye ya da HTTP tarihi; okunamazsa null. */
function retryAfterMs(header: string | null): number | null {
  if (header === null) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(header);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

function errorForStatus(status: number, detail: string | null = null): LlmError {
  if (status === 429) return new LlmError("rate_limited", status);
  if (status >= 500) return new LlmError("server_error", status);
  if (status === 401 || status === 403) return new LlmError("auth", status);
  return new LlmError("client_error", status, detail);
}

/**
 * Yalniz 400 (gecersiz istek) icin saglayicinin SABIT, deger yansitmayan alanlari:
 * `error.status` (ör. INVALID_ARGUMENT), `ErrorInfo.reason` ve `fieldViolations[].field`
 * (istek sema yolu). Serbest `message`/`description` ALINMAZ: Google bazen gonderilen
 * degeri (kullanici metni) mesaja yansitir. Her parca kimlik benzeri bicimle sinirlidir.
 */
export async function clientErrorDetail(response: Response): Promise<string | null> {
  const token = /^[A-Za-z][A-Za-z0-9_.[\]]{0,63}$/;
  try {
    const body = (await response.json()) as {
      error?: { status?: unknown; details?: unknown; message?: unknown };
    };
    const parts: string[] = [];
    const add = (value: unknown) => {
      if (typeof value === "string" && token.test(value) && parts.length < 6) parts.push(value);
    };
    add(body.error?.status);

    const details = Array.isArray(body.error?.details) ? body.error.details : [];
    for (const entry of details as Record<string, unknown>[]) {
      add(entry?.reason);
      const violations = Array.isArray(entry?.fieldViolations) ? entry.fieldViolations : [];
      for (const violation of violations as Record<string, unknown>[]) add(violation?.field);
    }
    // Yalniz yansima riski dusuk kisim: tirnak/ters tirnak icindeki her sey (gonderilen deger)
    // atilir, kalan kisa betimleme korunur (ör. "Unknown name \"x\" at 'input[1]'" -> "Unknown name at").
    const message = (body.error as { message?: unknown } | undefined)?.message;
    if (typeof message === "string") {
      const described = message
        .replace(/"[^"]*"|'[^']*'|`[^`]*`/g, "")
        .replace(/\s+/g, " ")
        .replace(/[A-Za-z0-9_-]{24,}/g, "")
        .trim()
        .slice(0, 100);
      if (described.length > 0) parts.push(described);
    }
    return parts.length > 0 ? parts.join(" ").slice(0, 160) : null;
  } catch {
    return null;
  }
}

/** Yanit govdesini okumadan birakir; icerigi hataya tasimayiz. */
async function discard(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Govde zaten tuketilmis ya da kapanmis; onemli degil.
  }
}

/** Basarili etkilesimden model metnini cikarir; bicim bozuksa `malformed_response`. */
function extractText(payload: unknown): string {
  if (!isRecord(payload)) throw new LlmError("malformed_response");
  const status = payload.status;
  if (status !== "completed") {
    const detail = typeof status === "string" && KNOWN_STATUSES.has(status) ? status : null;
    throw new LlmError(detail === null ? "malformed_response" : "incomplete", null, detail);
  }
  const steps = Array.isArray(payload.steps) ? payload.steps : [];
  const parts: string[] = [];
  for (const step of steps) {
    if (!isRecord(step) || step.type !== "model_output" || !Array.isArray(step.content)) continue;
    for (const item of step.content) {
      if (isRecord(item) && item.type === "text" && typeof item.text === "string") {
        parts.push(item.text);
      }
    }
  }
  const text = parts.join("");
  if (text.trim().length === 0) throw new LlmError("malformed_response");
  return text;
}

/**
 * Gorsel yoksa duz metin (eski sozlesme, bayt ayni). Gorsel varsa tek bir kullanici ADIMI:
 * `[{type:"user_input", content:[{type:"text"}, {type:"image", data, mime_type}...]}]`.
 *
 * Interactions API `input` dizisini STEP nesneleri olarak okur (UserInputStep.content =
 * Content[]); Content nesnelerini dogrudan diziye koymak uretimde HTTP 400 verdi
 * ("The value ... is not supported for ... type", ~24 Step turu listelendi). Karar 0078'in
 * ilk (Content dizisi) biçimi bu yuzden degistirildi.
 */
export function buildGeminiInput(request: LlmJsonRequest): string | Record<string, unknown>[] {
  if (!request.images || request.images.length === 0) return request.input;
  return [
    {
      type: "user_input",
      content: [
        { type: "text", text: request.input },
        ...request.images.map((image) => ({
          type: "image",
          data: image.dataBase64,
          mime_type: image.mimeType,
        })),
      ],
    },
  ];
}

export class GeminiClient implements LlmClient {
  readonly modelVersion: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly maxAttempts: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly thinkingLevel: string;

  constructor(
    private readonly apiKey: string,
    options: GeminiClientOptions = {},
  ) {
    this.fetchImpl = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? GEMINI_TIMEOUT_MS;
    this.maxAttempts = Math.max(1, options.maxAttempts ?? GEMINI_MAX_ATTEMPTS);
    this.sleep = options.sleep ?? defaultSleep;
    this.random = options.random ?? Math.random;
    this.modelVersion = options.model ?? GEMINI_MODEL;
    this.thinkingLevel = options.thinkingLevel ?? GEMINI_THINKING_LEVEL;
  }

  async generateJson(
    request: LlmJsonRequest,
    options: LlmCallOptions = {},
  ): Promise<LlmJsonResult> {
    const body = JSON.stringify({
      model: this.modelVersion,
      system_instruction: request.systemInstruction,
      input: buildGeminiInput(request),
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: request.schema,
      },
      generation_config: {
        max_output_tokens: request.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
        thinking_level: this.thinkingLevel,
      },
      safety_settings: GEMINI_SAFETY_SETTINGS,
      store: false,
    });

    const payload = await this.postWithRetry(body, options.onCall);
    const text = extractText(payload);
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      throw new LlmError("invalid_json");
    }
    return {
      value,
      usage: parseUsage(isRecord(payload) ? payload.usage : undefined),
      modelVersion: this.modelVersion,
    };
  }

  /** Her HTTP denemesi icin tam bir kez; gozlemci hatasi istemciyi etkilemez. */
  private report(onCall: LlmCallOptions["onCall"], call: Omit<LlmCall, "modelVersion">): void {
    if (!onCall) return;
    try {
      onCall({ modelVersion: this.modelVersion, ...call });
    } catch {
      // Muhasebe gozlemcisi hata verdi; saglayici sonucu degismez.
    }
  }

  private async postWithRetry(body: string, onCall?: LlmCallOptions["onCall"]): Promise<unknown> {
    for (let attempt = 1; ; attempt++) {
      let error: LlmError;
      let waitHint: number | null = null;
      // Karar 0244 (0b): deneme basina sure; `api_usage.latency_ms`a yazilir.
      const startedAt = performance.now();
      const latencyMs = () => Math.round(performance.now() - startedAt);
      try {
        const response = await this.fetchImpl(GEMINI_INTERACTIONS_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": this.apiKey,
          },
          body,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (response.ok) {
          let payload: unknown;
          try {
            payload = await response.json();
          } catch {
            this.report(onCall, {
              httpStatus: response.status,
              usage: null,
              latencyMs: latencyMs(),
            });
            throw new LlmError("malformed_response", response.status);
          }
          // Kullanim, cikti sonradan reddedilse (incomplete, gecersiz JSON) bile kaydedilir.
          this.report(onCall, {
            httpStatus: response.status,
            usage: isRecord(payload) && "usage" in payload ? parseUsage(payload.usage) : null,
            latencyMs: latencyMs(),
          });
          return payload;
        }
        this.report(onCall, { httpStatus: response.status, usage: null, latencyMs: latencyMs() });
        waitHint = retryAfterMs(response.headers.get("retry-after"));
        const detail = response.status === 400 ? await clientErrorDetail(response) : null;
        await discard(response);
        error = errorForStatus(response.status, detail);
      } catch (caught) {
        if (caught instanceof LlmError) throw caught;
        this.report(onCall, { httpStatus: null, usage: null, latencyMs: latencyMs() });
        const name = (caught as { name?: unknown } | null)?.name;
        // Ham hata (adres, ic mesaj) tasinmaz; yalnizca sinifi.
        error = new LlmError(
          name === "TimeoutError" || name === "AbortError" ? "timeout" : "network",
        );
      }

      if (!error.retryable || attempt >= this.maxAttempts) throw error;
      if (waitHint !== null && waitHint > MAX_RETRY_WAIT_MS) throw error;
      const backoff = BACKOFF_BASE_MS * 2 ** (attempt - 1);
      await this.sleep(Math.max(waitHint ?? 0, backoff + Math.floor(this.random() * backoff)));
    }
  }
}

type LlmEnv = Readonly<Record<string, string | undefined>>;

/**
 * Sunucu ortamindan istemci. Anahtar yoksa sahte istemciye DUSULMEZ:
 * `missing_api_key` atilir, cagiran (toplu is) "atlandi" yazar.
 */
export function getLlmClient(
  env: LlmEnv = process.env,
  options: GeminiClientOptions = {},
): LlmClient {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new LlmError("missing_api_key");
  return new GeminiClient(apiKey, options);
}
