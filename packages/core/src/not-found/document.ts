import { NOT_FOUND_COPY } from "./copy.ts";

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c,
  );
}

export interface NotFoundDocumentLink {
  readonly href: string;
  readonly label: string;
}

/**
 * Uygulama çizimi OLMADAN üretilen 404 belgesi. Next.js'te Route Handler içindeki
 * `notFound()` ve `proxy.ts` yanıtları `not-found.tsx`'i çizemez (gövde boş kalır; handler'da
 * `NextResponse.rewrite` de desteklenmez). Bu yüzden o iki yer bu belgeyi döndürür.
 *
 * Bakım belgesiyle (`maintenanceDocument`) aynı ilke: font, görsel, betik, analitik, veritabanı
 * yok; sistem renkleri açık/koyu temayı kendiliğinden verir, koda renk gömülmez.
 */
export function notFoundDocument(
  options: {
    readonly homeHref?: string;
    readonly homeLabel?: string;
    readonly links?: readonly NotFoundDocumentLink[];
  } = {},
): string {
  const homeHref = options.homeHref ?? "/";
  const homeLabel = options.homeLabel ?? NOT_FOUND_COPY.homeAction;
  const links = options.links ?? [
    { href: "/trendler", label: "Trendler" },
    { href: "/kesfet", label: "Keşfet" },
  ];
  const secondary = links
    .map((l) => `<a class="secondary" href="${escapeHtml(l.href)}">${escapeHtml(l.label)}</a>`)
    .join("");
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="color-scheme" content="light dark"><title>${escapeHtml(NOT_FOUND_COPY.eyebrow)} – ManiCepte</title>
<style>
:root{color-scheme:light dark;--paper:Canvas;--ink:CanvasText;--surface:color-mix(in srgb,CanvasText 3%,Canvas);--line:color-mix(in srgb,CanvasText 15%,Canvas);--muted:color-mix(in srgb,CanvasText 65%,Canvas);--control:GrayText}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.6 system-ui,-apple-system,sans-serif}
.page{min-height:100svh;max-width:1120px;margin:auto;padding:24px;display:flex;flex-direction:column}
.brand{display:flex;align-items:center;gap:10px;font-size:22px;font-weight:750;letter-spacing:-.7px;color:inherit;text-decoration:none;width:max-content}
.brand-mark{display:grid;place-items:center;width:38px;height:38px;background:var(--ink);color:var(--paper);border-radius:12px;font-size:23px;font-weight:850}
main{flex:1;display:grid;align-content:center;padding:48px 0}
.hero{display:grid;gap:20px;justify-items:start;max-width:680px;width:100%;margin-inline:auto;padding:clamp(24px,5vw,48px);border:1px solid var(--line);border-radius:20px;background:var(--surface)}
.mark{position:relative;width:52px;height:38px}.mark span{position:absolute;left:0;height:6px;border-radius:999px;background:currentColor}.mark span:first-child{top:6px;width:52px}.mark span:last-child{bottom:6px;width:34px}
.eyebrow{margin:0;color:var(--muted);font-size:13px;font-weight:600;letter-spacing:.04em}
h1{margin:0;font-size:clamp(28px,5vw,44px);line-height:1.15;letter-spacing:-.04em;font-weight:650;overflow-wrap:anywhere}
.body{margin:0;color:var(--muted);overflow-wrap:anywhere}.hint{margin:0;color:var(--muted);font-size:14px}
.actions{display:flex;flex-wrap:wrap;gap:12px}
.primary,.secondary{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:10px 20px;border-radius:999px;font-size:15px;font-weight:600;text-decoration:none}
.primary{background:var(--ink);color:var(--paper);border:1px solid var(--ink)}.secondary{background:var(--paper);color:var(--ink);border:1px solid var(--control)}
a:focus-visible{outline:2px solid var(--ink);outline-offset:3px}
@media(max-width:480px){.page{padding:16px}.actions{flex-direction:column;align-items:stretch;width:100%}}
</style></head><body><div class="page"><header><a class="brand" href="${escapeHtml(homeHref)}"><span class="brand-mark" aria-hidden="true">M</span>ManiCepte</a></header><main><section class="hero" aria-labelledby="not-found-title"><div class="mark" aria-hidden="true"><span></span><span></span></div><p class="eyebrow">${escapeHtml(NOT_FOUND_COPY.eyebrow)}</p><h1 id="not-found-title">${escapeHtml(NOT_FOUND_COPY.title)}</h1><p class="body">${escapeHtml(NOT_FOUND_COPY.body)}</p><div class="actions"><a class="primary" href="${escapeHtml(homeHref)}">${escapeHtml(homeLabel)}</a>${secondary}</div><p class="hint">${escapeHtml(NOT_FOUND_COPY.hint)}</p></section></main></div></body></html>`;
}

/** 404 yanıtı başlıkları: dizine girmez, önbelleğe alınmaz (aynı adres sonradan geçerli olabilir). */
export const NOT_FOUND_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store, max-age=0",
  "x-robots-tag": "noindex",
  "x-content-type-options": "nosniff",
} as const;

/** Tarayıcıya giden tam 404 yanıtı. HEAD için gövde atlanır (durum ve başlıklar aynı). */
export function notFoundResponse(
  method: string,
  options?: Parameters<typeof notFoundDocument>[0],
): Response {
  return new Response(method === "HEAD" ? null : notFoundDocument(options), {
    status: 404,
    headers: NOT_FOUND_HEADERS,
  });
}
