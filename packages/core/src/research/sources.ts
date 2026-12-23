/**
 * Kaynak seçimi (saf, deterministik): katman, model eşleşmesi ve alan adı çeşitliliği.
 * Perakendeci sayfaları kanıt olmaz (karar 0273): fiyat katalogdan gelir, dış çıkış tıklama ister.
 */
import { matchesOption } from "../chat/safe-compare.ts";
import { toSafePublicUrl } from "../web-search/url-safety.ts";
import type { SearchHit, Source, SourceTier } from "./types.ts";

const RETAILERS = [
  "trendyol.com",
  "hepsiburada.com",
  "n11.com",
  "amazon.com.tr",
  "amazon.com",
  "aliexpress.com",
  "pttavm.com",
  "pazarama.com",
  "teknosa.com",
  "mediamarkt.com.tr",
  "vatanbilgisayar.com",
  "gratis.com",
  "rossmann.com.tr",
  "sephora.com.tr",
  "boyner.com.tr",
  "ciceksepeti.com",
  "akakce.com",
  "cimri.com",
  "epey.com",
  "ebay.com",
  "alibaba.com",
  "letgo.com",
  "footlocker.be",
  "e-bebek.com",
  "dermoeczanem.com",
  "evdeeczane.com",
  "dermokozmetika.com.tr",
  "efarma.com",
  "perfumesclub.fr",
  "perfumesclub.pt",
  "parfum.gen.tr",
  "easycep.com",
  "eneba.com",
];
const REVIEWS = [
  "gsmarena.com",
  "rtings.com",
  "notebookcheck.net",
  "dxomark.com",
  "theverge.com",
  "tomsguide.com",
  "techradar.com",
  "cnet.com",
  "webtekno.com",
  "shiftdelete.net",
  "donanimhaber.com",
  "chip.com.tr",
  "log.com.tr",
  "fragrantica.com",
  "basenotes.com",
  "nytimes.com",
  "consumerreports.org",
  "which.co.uk",
  "phonearena.com",
  "androidpolice.com",
  "notebookcheck-tr.com",
  "lesnumeriques.com",
  "runnea.com",
  "marathonhandbook.com",
  "byrdie.com",
  "chairsfx.com",
  "adac.de",
  "anwb.nl",
  "kindersitzprofis.de",
];
const COMMUNITY = ["reddit.com", "technopat.net", "eksisozluk.com", "kizlarsoruyor.com"];
/** Arama ve sosyal akışlar kanıt değildir. */
const BLOCKED = [
  "google.com",
  "bing.com",
  "youtube.com",
  "tiktok.com",
  "instagram.com",
  "x.com",
  "facebook.com",
  "pinterest.com",
];

const within = (host: string, list: readonly string[]): boolean =>
  list.some((d) => host === d || host.endsWith(`.${d}`));

/** Alan adı ASCII'dir: "IKEA" → "ikea" (tr-TR "ıkea" yapar), "Arçelik" → "arcelik". */
const compact = (value: string): string =>
  value
    .toLowerCase()
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[^a-z0-9]+/g, "");

/** Ürün adında markanın yazılmadığı ya da alan adının farklı olduğu üreticiler. */
const BRAND_DOMAINS: Record<string, RegExp> = {
  "apple.com": /\b(iphone|ipad|macbook|airpods|imac)\b/i,
  "google.com": /\bpixel\b/i,
  "mi.com": /\bxiaomi\b/i,
  "cybex-online.com": /\bcybex\b/i,
  "chiccousa.com": /\bchicco\b/i,
};

export function tierOf(host: string, entities: readonly string[]): SourceTier | null {
  const owned = Object.entries(BRAND_DOMAINS).some(
    ([domain, product]) => within(host, [domain]) && entities.some((e) => product.test(e)),
  );
  // store.google.com üretici sayfasıdır; aramanın kendisi aşağıda engellenir.
  if (owned && host !== "google.com") return "manufacturer";
  if (within(host, BLOCKED)) return null;
  if (within(host, RETAILERS)) return "retailer";
  if (within(host, REVIEWS)) return "review";
  if (within(host, COMMUNITY)) return "community";
  // Üretici: alan adının ana etiketi, modelin marka sözcüğüyle aynı ("samsung.com" ↔ "Samsung S25").
  const labels = host.split(".");
  const brandLabel = labels.at(host.endsWith(".com.tr") || host.endsWith(".co.uk") ? -3 : -2) ?? "";
  const label = compact(brandLabel);
  const brand = entities.some(
    (e) =>
      compact(e.split(/\s+/)[0] ?? "") === label ||
      (label.length >= 6 && compact(e).startsWith(label)),
  );
  return brand && label.length >= 3 ? "manufacturer" : "other";
}

const WEIGHT: Record<Exclude<SourceTier, "retailer">, number> = {
  manufacturer: 30,
  review: 24,
  community: 12,
  other: 6,
};

export function selectSources(
  hits: readonly SearchHit[],
  entities: readonly string[],
  limit: number,
): Source[] {
  const scored = hits.flatMap((hit, rank) => {
    let host: string;
    try {
      host = new URL(hit.url).hostname.replace(/^www\./, "");
    } catch {
      return [];
    }
    // Okunamayacak adres kaynak yeri harcamasın.
    if (!toSafePublicUrl(hit.url)) return [];
    const tier = tierOf(host, entities);
    if (tier === null || tier === "retailer" || /\.pdf($|\?)/i.test(hit.url)) return [];
    const head = `${hit.title} ${hit.snippet.slice(0, 600)}`;
    const matched = entities.filter((e) => matchesOption(e, head)).length;
    const score = WEIGHT[tier] + matched * 8 + (hit.date ? 2 : 0) - rank * 0.5;
    return [{ hit, host, tier, score }];
  });
  scored.sort((a, b) => b.score - a.score);
  const perDomain = new Map<string, number>();
  const picked: Source[] = [];
  for (const { hit, host, tier } of scored) {
    const used = perDomain.get(host) ?? 0;
    if (used >= 2) continue;
    perDomain.set(host, used + 1);
    picked.push({ ...hit, id: `s${picked.length + 1}`, domain: host, tier });
    if (picked.length === limit) break;
  }
  return picked;
}
