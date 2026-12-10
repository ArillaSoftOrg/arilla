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

const compact = (value: string): string =>
  value.toLocaleLowerCase("tr-TR").replace(/[^\p{L}\p{N}]+/gu, "");

export function tierOf(host: string, entities: readonly string[]): SourceTier | null {
  if (within(host, BLOCKED)) return null;
  if (within(host, RETAILERS)) return "retailer";
  if (within(host, REVIEWS)) return "review";
  if (within(host, COMMUNITY)) return "community";
  // Üretici: alan adının ana etiketi, modelin marka sözcüğüyle aynı ("samsung.com" ↔ "Samsung S25").
  const labels = host.split(".");
  const brandLabel = labels.at(host.endsWith(".com.tr") || host.endsWith(".co.uk") ? -3 : -2) ?? "";
  const brand = entities.some((e) => compact(e.split(/\s+/)[0] ?? "") === compact(brandLabel));
  return brand && brandLabel.length >= 3 ? "manufacturer" : "other";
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
