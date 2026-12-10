/**
 * Kaynak sayfası okuma: robots kuralı, SSRF-güvenli indirme (`web-search/safe-fetch.ts`), toplam süre
 * sınırı ve düz metin. Metin güvenilmeyen veridir; saklanmaz.
 */
import { isAllowed, parseRobots } from "../live-discovery/robots.ts";
import { safeGet } from "../web-search/safe-fetch.ts";

export const PAGE_MAX_BYTES = 1_500_000;
export const PAGE_DEADLINE_MS = 6_000;
export const PAGE_MAX_CHARS = 14_000;

export type PageResult = { ok: true; text: string } | { ok: false; reason: string };
export type PageReader = (url: string, signal?: AbortSignal) => Promise<PageResult>;

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

const plain = (cell: string): string =>
  cell
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Karşılaştırma tablosu (etiket + en az iki sütun) "[sütun] etiket: değer" satırlarına çevrilir;
 * böylece değerin hangi ürüne ait olduğu metinde kalır. Düzensiz tablo aynen bırakılır.
 */
function expandTables(html: string): string {
  return html.replace(/<table\b[^>]*>((?:(?!<table\b)[\s\S])*?)<\/table>/gi, (all, inner) => {
    const rows = [...String(inner).matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((row) =>
      [...(row[1] ?? "").matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) =>
        plain(c[1] ?? ""),
      ),
    );
    const [header, ...body] = rows;
    if (!header || header.length < 3 || body.length === 0) return all;
    if (body.some((row) => row.length !== header.length)) return all;
    const lines = header
      .slice(1)
      .flatMap((column, i) => body.map((row) => `[${column}] ${row[0]}: ${row[i + 1]}`));
    return `<p>${lines.join("</p><p>")}</p>`;
  });
}

/** Betik, stil, gezinme atılır; blok sınırları satır sonu olur. */
export function htmlToText(html: string): string {
  return expandTables(html.replace(/<!--[\s\S]*?-->/g, " "))
    .replace(/<(script|style|noscript|svg|nav|footer|header|aside|form)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|table|ul|ol)>|<br\s*\/?>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " | ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Math.min(Number(code), 0x10ffff)))
    .replace(/&([a-z]+);/gi, (all, name) => ENTITIES[name.toLowerCase()] ?? all)
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/ ?\n[ \n]*/g, "\n")
    .trim();
}

export function decodeBody(body: Buffer, contentType: string): string {
  const declared =
    /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ??
    /<meta[^>]+charset=["']?([\w-]+)/i.exec(body.subarray(0, 2048).toString("latin1"))?.[1] ??
    "utf-8";
  try {
    return new TextDecoder(declared.toLowerCase()).decode(body);
  } catch {
    return new TextDecoder("utf-8").decode(body);
  }
}

export function createPageReader(get: typeof safeGet = safeGet): PageReader {
  const robots = new Map<string, Promise<ReturnType<typeof parseRobots> | null>>();
  const rulesFor = (origin: string) => {
    let found = robots.get(origin);
    if (!found) {
      found = get(`${origin}/robots.txt`, {
        maxBytes: 200_000,
        timeoutMs: 3_000,
        accept: "text/plain",
        signal: AbortSignal.timeout(3_000),
      }).then((res) => {
        // 4xx: kural yok. 401/403, 5xx ya da yanıtsızlık: okunmaz (temkinli).
        if (!res || res.status === 401 || res.status === 403 || res.status >= 500) return null;
        return parseRobots(res.status === 200 ? res.body.toString("utf-8") : "", "ManiCepteBot");
      });
      robots.set(origin, found);
    }
    return found;
  };
  return async (url, signal) => {
    const parsed = new URL(url);
    const rules = await rulesFor(parsed.origin);
    if (!rules || !isAllowed(rules, `${parsed.pathname}${parsed.search}`)) {
      return { ok: false, reason: "robots" };
    }
    const deadline = AbortSignal.timeout(PAGE_DEADLINE_MS);
    const response = await get(url, {
      maxBytes: PAGE_MAX_BYTES,
      timeoutMs: PAGE_DEADLINE_MS,
      accept: "text/html",
      keepPath: true,
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    });
    if (!response) return { ok: false, reason: "unreachable" };
    if (response.status !== 200) return { ok: false, reason: `http_${response.status}` };
    if (!response.contentType.includes("text/html")) return { ok: false, reason: "content_type" };
    const text = htmlToText(decodeBody(response.body, response.contentType));
    return text.length < 200
      ? { ok: false, reason: "empty" }
      : { ok: true, text: text.slice(0, PAGE_MAX_CHARS) };
  };
}
