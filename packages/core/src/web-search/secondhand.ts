/**
 * İkinci el ilan araması, kapalı pilot (docs/decisions/0342). Saf modül: model, DB, ağ, saat yok.
 *
 * Kaynak yalnız arama motorunun ORGANİK sonucudur (SerpApi); ilan siteleri açılmaz ve taranmaz. Sonuçtan yalnız
 * başlık ve doğrudan ilan adresi alınır. Açıklama metni (snippet) HİÇ kullanılmaz: kişisel veri ve başka ürüne ait
 * fiyat taşıyabilir. Fiyat yalnız ilanın kendi başlığında TEK bir tutar varsa gösterilir.
 */
import { contradictsColor, relevanceMode } from "../search/relevance/relevance.ts";
import { assessTitleFit } from "./live-title-fit.ts";
import { asciiFold } from "./query.ts";

type Env = Readonly<Record<string, string | undefined>>;

export type ListingPlatform = "sahibinden" | "letgo" | "dolap";
export type ListingCategory = "electronics" | "fashion" | "furniture" | "other";

export const LISTING_PLATFORMS: Record<
  ListingPlatform,
  { label: string; host: string; site: string; path: RegExp }
> = {
  sahibinden: {
    label: "Sahibinden",
    host: "sahibinden.com",
    site: "sahibinden.com/ilan/",
    path: /^\/ilan\/.+/,
  },
  letgo: { label: "Letgo", host: "letgo.com", site: "letgo.com/item/", path: /^\/item\/.+/ },
  dolap: { label: "Dolap", host: "dolap.com", site: "dolap.com/urun/", path: /^\/urun\/.+/ },
};

/** Bayrak VE hesap listesi; `*` = oturum açmış herkes (karar 0342, 30 Aralık eki). */
export function isSecondHandEnabledFor(userId: number, env: Env = process.env): boolean {
  if (env.CHAT_SECONDHAND?.trim().toLowerCase() !== "on") return false;
  return (env.CHAT_SECONDHAND_USERS ?? "")
    .split(",")
    .map((part) => part.trim())
    .some((part) => part === "*" || part === String(userId));
}

const fold = (text: string): string => asciiFold(text).toLowerCase().replace(/\s+/g, " ").trim();

const SECOND_HAND_PHRASE =
  /(?<![a-z0-9])(ikinci el\p{L}*|2\s?\.?\s?el\p{L}*|kullanilmis)(?![a-z0-9])/gu;
/** "ikinci el olmasın", "ikinci el değil", "ikinci el istemiyorum". */
const NEGATED =
  /(ikinci el|2\s?\.?\s?el|kullanilmis)\p{L}*\s+(\p{L}+\s+)?(olmasin|olmayan|degil|istemiyorum|haric)/u;
const REVIEW_INTENT =
  /(?<![a-z0-9])(inceleme\p{L}*|yorum\p{L}*|nasil|mantikli mi|alinir mi|dikkat)(?![a-z0-9])/u;

export function asksSecondHand(text: string): boolean {
  const folded = fold(text);
  if (folded.length < 6 || folded.length > 300) return false;
  SECOND_HAND_PHRASE.lastIndex = 0;
  return SECOND_HAND_PHRASE.test(folded) && !NEGATED.test(folded) && !REVIEW_INTENT.test(folded);
}

/** Ürün olmayan sözcükler (katlanmış biçim). */
const FILLER =
  /^(ikinci|el|elden|2el|kullanilmis|ilan\p{L}*|satilik|satan\p{L}*|ariyorum|arar\p{L}*|ara|bak|bakar\p{L}*|bul|bulur\p{L}*|goster\p{L}*|listele\p{L}*|istiyorum|isterim|almak|alacagim|var|mi|misin|musun|bana|bir|lutfen|de|da|olan\p{L}*|olsun|urun\p{L}*|internet\p{L}*|icin|ve|tl|alti|altinda|arasi)$/u;

/** Mesajdan ürün sözcükleri (özgün yazımla). Boşsa mesajda ürün yoktur. */
export function secondHandProduct(text: string): string {
  return text
    .replace(/(?<![\p{L}\p{N}])2\s?\.?\s?el\p{L}*/giu, " ")
    .replace(/\d[\d.]*\s*(?:tl|₺)/giu, " ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token !== "" && !FILLER.test(fold(token)))
    .join(" ")
    .slice(0, 100);
}

const CATEGORY_WORDS: [ListingCategory, RegExp][] = [
  [
    "furniture",
    /(?<![a-z])(koltuk|kanepe|masa|masasi|sandalye|dolap|dolabi|gardirop|yatak|baza|sehpa|kitaplik|raf|konsol takimi|yemek takimi|berjer|puf|komodin|mobilya|cekyat|sifonyer|vitrin)/u,
  ],
  [
    "electronics",
    /(?<![a-z])(iphone|ipad|macbook|samsung galaxy|xiaomi|telefon|tablet|laptop|bilgisayar|playstation|ps[345](?![a-z0-9])|xbox|nintendo|televizyon|tv(?![a-z])|monitor|kulaklik|airpods|kamera|fotograf makinesi|drone|ekran karti|konsol|akilli saat|apple watch|hoparlor|buzdolabi|camasir makinesi|supurge|dyson)/u,
  ],
  [
    "fashion",
    /(?<![a-z])(ayakkabi|sneaker|bot|cizme|sandalet|terlik|mont|kaban|ceket|elbise|etek|pantolon|jean|kot(?![a-z])|gomlek|tisort|t-shirt|sweatshirt|kazak|hirka|canta|cuzdan|kemer|sapka|gozluk|taki|kolye|yelek|abiye|forma|nike|adidas|zara|mango|bershka|puma|new balance|converse|vans|h&m|lcw|koton|mavi)/u,
  ],
];

export function listingCategory(product: string): ListingCategory {
  const folded = fold(product);
  return CATEGORY_WORDS.find(([, words]) => words.test(folded))?.[0] ?? "other";
}

/** Kategoriye göre kaynak (0342): Dolap yalnız modada (ölçümde diğer kategorilerde alakasız sonuç). */
export function platformsFor(category: ListingCategory): ListingPlatform[] {
  return category === "fashion" ? ["sahibinden", "dolap", "letgo"] : ["sahibinden", "letgo"];
}

export interface Listing {
  platform: ListingPlatform;
  title: string;
  url: string;
  /** Yalnız ilan başlığında tek tutar varsa; yoksa `null` (fiyat yeri boş kalır). */
  priceKurus: number | null;
  /** Arama sonucunun küçük görseli (yalnız beyaz listedeki adres); ilan sayfasından ALINMAZ. */
  imageUrl: string | null;
}

const THUMB_HOSTS = /^(?:encrypted-tbn\d\.gstatic\.com|serpapi\.com)$/;

/** Arama motorunun küçük görseli: Google önbelleği ya da SerpApi görsel yolu; başka hiçbir adres. */
export function listingThumbnail(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (!THUMB_HOSTS.test(url.hostname)) return null;
    if (url.hostname === "serpapi.com" && !/^\/searches\/[^/]+\/images\//.test(url.pathname)) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

export const LISTING_THUMB_HOSTS = THUMB_HOSTS;

const PRICE = /(\d{1,3}(?:\.\d{3})+|\d{2,7})(?:,(\d{2}))?\s*(?:TL(?![\p{L}])|₺)/giu;
/** Tutar ilanın satış fiyatı olmayabilir. */
const NOT_A_PRICE = /(taksit|kapora|indirim|kargo|alti|ustu|baslayan|aylik|peşin fark|pesin fark)/u;

export function titlePriceKurus(title: string): number | null {
  const found = [...title.matchAll(PRICE)];
  if (found.length !== 1 || NOT_A_PRICE.test(fold(title))) return null;
  const [, whole = "", cents = "00"] = found[0] ?? [];
  const kurus = Number(whole.replaceAll(".", "")) * 100 + Number(cents);
  return Number.isSafeInteger(kurus) && kurus > 0 ? kurus : null;
}

const SUFFIXES = [
  // Arama motorunun yarıda kestiği site sloganı ("- letgo'dan Sıfırından Uygun") ve liste eki.
  /\s*[-|–]\s*(?:letgo'dan|Sıfırından)[^-|–]*$/iu,
  /\s+Fiyatı\s*$/iu,
  /\s*[-|–]\s*İkinci El(?:\s+[\d.,]+\s*TL)?\s*$/iu,
  /\s*[-|–]\s*(?:letgo'dan\s+)?Sıfırından Uygun Fiyata Al\s*$/iu,
  /\s*sahibinden\.com(?:'da|da)?(?:\s*[-–]\s*\d+)?\s*$/iu,
  /\s*[-|–]\s*(?:letgo|Dolap(?:\.com)?|sahibinden(?:\.com)?)\s*$/iu,
  /\s*[-–]\s*\d{6,}\s*$/u,
  /\s*(?:\.\.\.|…)\s*$/u,
];
const PHONE = /(?:\+?90[\s.-]?)?\(?0?5\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}/g;

export function cleanListingTitle(raw: string): string {
  let title = raw.replace(PHONE, "").replace(/\s+/g, " ").trim();
  for (let pass = 0; pass < 2; pass++) {
    for (const suffix of SUFFIXES) title = title.replace(suffix, "").trim();
  }
  return title.slice(0, 120);
}

const OPTIONAL = /^(kadin|erkek|bayan|unisex|gb|tb|model)$/u;
const tokens = (text: string): string[] =>
  fold(text)
    .replace(/(\d)([a-z])/g, "$1 $2")
    .replace(/([a-z])(\d)/g, "$1 $2")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

const VARIANT = /^(pro|max|plus|mini|ultra|lite|fe|se)$/u;

/**
 * "iPhone 15" isterken "iPhone 15 Pro" başka modeldir: sorulan sayının HER geçişinin ardından sorulmamış bir model
 * eki geliyorsa düşer.
 */
function otherModel(need: readonly string[], have: readonly string[]): boolean {
  return need
    .filter((token) => /^\d+$/.test(token))
    .some((number) => {
      const after = have.flatMap((word, i) => (word === number ? [have[i + 1] ?? ""] : []));
      return after.length > 0 && after.every((next) => VARIANT.test(next) && !need.includes(next));
    });
}

/** Ürünün her ayırt edici sözcüğü başlıkta geçmeli (Türkçe ekler için önek eşleşmesi); aksesuar/parça düşer. */
export function listingMatches(product: string, title: string): boolean {
  const have = tokens(title);
  const need = tokens(product).filter((token) => !OPTIONAL.test(token));
  if (need.length === 0) return false;
  const all = need.every((want) =>
    have.some((word) =>
      want.length >= 3 && !/^\d+$/.test(want) ? word.startsWith(want) : word === want,
    ),
  );
  if (!all || otherModel(need, have)) return false;
  // Karar 0370: istenen renkten baska renk yazan ilan gosterilmez.
  if (relevanceMode() === "on" && contradictsColor(product, title)) return false;
  const fit = assessTitleFit(product, title);
  return fit.accessoryQuery || !fit.partOrAccessory;
}

/** Organik satırları doğrulanmış ilanlara çevirir: yalnız ilgili sitenin doğrudan ilan yolu, sorgu dizesi atılır. */
export function toListings(
  platform: ListingPlatform,
  rows: readonly { title: string; link: string; thumbnail?: string }[],
  product: string,
): Listing[] {
  const rule = LISTING_PLATFORMS[platform];
  const seen = new Set<string>();
  const out: Listing[] = [];
  for (const row of rows) {
    let url: URL;
    try {
      url = new URL(row.link);
    } catch {
      continue;
    }
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password || url.port) continue;
    if (host !== rule.host && host !== `www.${rule.host}`) continue;
    if (!rule.path.test(url.pathname) || seen.has(url.pathname)) continue;
    const title = cleanListingTitle(row.title);
    if (title === "" || !listingMatches(product, title)) continue;
    seen.add(url.pathname);
    out.push({
      platform,
      title,
      url: `${url.origin}${url.pathname}`,
      priceKurus: titlePriceKurus(row.title),
      imageUrl: listingThumbnail(row.thumbnail),
    });
  }
  return out;
}

/** Siteler sırayla dönüşümlü karışır; hiçbir site diğerini boğmaz. */
export function interleave(groups: readonly (readonly Listing[])[], limit: number): Listing[] {
  const out: Listing[] = [];
  for (let i = 0; out.length < limit && groups.some((g) => i < g.length); i++) {
    for (const group of groups) {
      const item = group[i];
      if (item && out.length < limit) out.push(item);
    }
  }
  return out;
}
