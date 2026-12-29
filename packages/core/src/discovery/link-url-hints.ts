/**
 * Yapıştırılan adresin KENDİSİNDEN okunanlar (karar 0334) — saf fonksiyonlar.
 * Sayfa getirilmez: robots izni ya da mağaza yanıtı gerekmez, yalnız kullanıcının
 * verdiği metin ayrıştırılır. Ürün adı ipucu bir tahmindir; fiyat, stok ya da
 * "aynı ürün" kanıtı DEĞİLDİR. Kanıt yalnız mağazanın ilan kimliğidir.
 */

export interface ListingKey {
  /** `merchant.domain`. */
  domain: string;
  /** Katalogdaki `offer.external_id` ile aynı biçim. */
  listingId: string;
}

export interface LinkUrlHints {
  listing: ListingKey | null;
  title: string | null;
}

/** Mağaza -> ilan kimliği kalıbı. Yalnız katalogda kimliği bu biçimde tutulanlar. */
const LISTING_PATTERNS: ReadonlyMap<string, RegExp> = new Map([
  ["trendyol.com", /-p-(\d+)$/i],
  ["hepsiburada.com", /-pm?-([A-Za-z0-9]+)$/i],
  ["amazon.com.tr", /\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:\/|$)/i],
]);

function decode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function wordsOf(segment: string): string[] {
  return decode(segment)
    .split(/[-_+\s]+/)
    .filter((word) => word.length > 0);
}

const hasEnoughWords = (words: readonly string[]) =>
  words.filter((word) => /\p{L}{2,}/u.test(word)).length >= 2;

export function linkUrlHints(normalizedUrl: string): LinkUrlHints {
  let url: URL;
  try {
    url = new URL(normalizedUrl);
  } catch {
    return { listing: null, title: null };
  }
  const domain = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
  const path = url.pathname.replace(/\/+$/, "");
  const listingId = LISTING_PATTERNS.get(domain)?.exec(path)?.[1] ?? null;
  const listing = listingId ? { domain, listingId } : null;

  const segments = path.split("/").filter(Boolean);
  const dp = segments.indexOf("dp");
  let candidate: string | null = null;
  let prefix = "";
  if (dp > 0) {
    candidate = segments[dp - 1] ?? null;
  } else if (dp === -1) {
    const last = segments.at(-1) ?? "";
    candidate = last.replace(/-pm?-[A-Za-z0-9]+$/i, "");
    // Trendyol: /<marka>/<ad>-p-<id>
    if (domain === "trendyol.com" && segments.length === 2) prefix = `${segments[0]} `;
  }
  const words = candidate ? wordsOf(`${prefix}${candidate}`) : [];
  // Ardışık tekrar (marka hem yolda hem adda) bir kez kalır.
  const unique = words.filter((word, i) => word.toLowerCase() !== words[i - 1]?.toLowerCase());
  const title = hasEnoughWords(unique) ? unique.join(" ").slice(0, 300) : null;
  return { listing, title };
}
