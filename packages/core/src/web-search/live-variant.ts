/**
 * Harici ürün varyant denetimi (docs/decisions/0321, Faz C-1 eki): model numarası, ürün hattı, kapasite, hacim,
 * renk ve çok renkli başlık. Saf: DB, ağ, model ve ortam değişkeni yok; sağlayıcıdan bağımsızdır (yalnız başlık ve
 * isteğe bağlı mağaza adresi okur), bu yüzden SerpApi ve ileride eklenecek başka bir sağlayıcı aynı kuralı kullanır.
 *
 * Neden ayrı dosya: `query.ts` renk/kapasite çıkarımı katalog dışı web aramasında (Gemini grounding) kullanılıyor
 * ve değişmemelidir; bu modül onu DEĞİŞTİRMEZ. `sameProductLine` ayrıca `live-match.ts`te yine uygulanır.
 *
 * Karar kuralları (bağımsız SearchApi prototipinde gerçek yanıtlarla ölçüldü):
 * - Model numarası / ürün hattı / kapasite / hacim çelişkisi teklifi ELER (başka ürün ya da başka varyant).
 * - Yalnız renk farkı teklifi ayırır (`color_differs`), elemez.
 * - Başlıkta birden çok renk adı varsa mağaza adresindeki `renk=`/`color=` parametresi bunlardan biriyse o kullanılır;
 *   değilse renk BELİRSİZ kalır (tahmin edilmez).
 */
import { asciiFold } from "./query.ts";

/** Uzun adlar önce: "uzay grisi" içindeki "gri" ayrıca sayılmaz. */
const COLORS: readonly string[] = [
  "sis mavisi",
  "uzay grisi",
  "uzay siyahi",
  "kok yesil",
  "adacayi",
  "koyu gri",
  "acik mavi",
  "gece yarisi",
  "yildiz isigi",
  "derin mavi",
  "kozmik turuncu",
  "beyaz",
  "siyah",
  "mavi",
  "kirmizi",
  "yesil",
  "gri",
  "pembe",
  "mor",
  "sari",
  "turuncu",
  "altin",
  "gumus",
  "bej",
  "lacivert",
  "kahverengi",
  "antrasit",
  "krem",
  "fume",
  "lavanta",
  "titanyum",
  "bordo",
  "haki",
  "ekru",
  "turkuaz",
];

const TIER_RE = /\b(pro|max|plus|ultra|mini|air|fe|lite|se|edge|neo|turbo)\b/g;
const UNIT_RE = /(\d+(?:[.,]\d+)?)\s?(tb|gb|ml|lt|l)\b/g;

export interface LiveVariant {
  /** GB cinsinden depolama/bellek değerleri. */
  capacities: ReadonlySet<number>;
  /** ml cinsinden hacimler. */
  volumes: ReadonlySet<number>;
  /** Tek ve kesin renk; çok renkli başlıkta adres ipucu yoksa `null`. */
  color: string | null;
  /** Başlıkta adı geçen tüm renkler. */
  colors: readonly string[];
  /** Başlıkta birden çok renk var ve biri seçilemedi. */
  colorAmbiguous: boolean;
  /** Birimsiz model sayıları ve `17e` / `s24` biçimli işaretler. */
  nums: ReadonlySet<string>;
  /** Pro / Max / Plus ... sınıf sözcükleri. */
  line: ReadonlySet<string>;
}

function colorHint(url: string | null): string | null {
  if (url === null) return null;
  try {
    const params = new URL(url).searchParams;
    const raw = params.get("renk") ?? params.get("color") ?? params.get("colour") ?? "";
    return raw === "" ? null : asciiFold(raw).trim();
  } catch {
    return null;
  }
}

export function extractLiveVariant(title: string, url: string | null = null): LiveVariant {
  const text = asciiFold(title);
  const capacities = new Set<number>();
  const volumes = new Set<number>();
  for (const m of text.matchAll(UNIT_RE)) {
    const n = Number((m[1] ?? "").replace(",", "."));
    if (!Number.isFinite(n)) continue;
    if (m[2] === "tb") capacities.add(n * 1024);
    else if (m[2] === "gb") capacities.add(n);
    else volumes.add(m[2] === "ml" ? n : n * 1000);
  }

  const found: string[] = [];
  let rest = text;
  for (const color of COLORS) {
    if (new RegExp(`(^|[^a-z])${color}([^a-z]|$)`).test(rest)) {
      found.push(color);
      rest = rest.split(color).join(" ");
    }
  }
  let color: string | null = found.length === 1 ? (found[0] ?? null) : null;
  if (found.length > 1) {
    const hint = colorHint(url);
    color = hint !== null && found.includes(hint) ? hint : null;
  }

  const stripped = text
    .replace(/\d+(?:[.,]\d+)?\s?(tb|gb|ml|lt|l|hz|mah|w|inc|inch|cm|mm)\b/g, " ")
    .replace(/\b\d+(?:[.,]\d+)?["”]/g, " ");
  const nums = new Set([...stripped.matchAll(/\b\d{1,3}[a-z]?\b/g)].map((m) => m[0]));
  const line = new Set([...text.matchAll(TIER_RE)].map((m) => m[1] as string));
  return {
    capacities,
    volumes,
    color,
    colors: found,
    colorAmbiguous: found.length > 1 && color === null,
    nums,
    line,
  };
}

const sameSet = <T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean =>
  a.size === b.size && [...a].every((x) => b.has(x));
const shares = <T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean => [...a].some((x) => b.has(x));

export type LiveVariantExclusion = "model" | "model_line" | "capacity" | "volume";

export type LiveVariantVerdict =
  | { verdict: "match"; unverified: boolean }
  | { verdict: "color_differs"; unverified: boolean }
  | { verdict: "excluded"; reason: LiveVariantExclusion };

/**
 * `reference` ile `other` karşılaştırılır. `unverified`: yalnız bir tarafta kapasite var (aynı varyant olduğu
 * kanıtlanamaz) ya da renk çok renkli başlıkta belirsiz.
 */
export function compareLiveVariant(reference: LiveVariant, other: LiveVariant): LiveVariantVerdict {
  if (reference.nums.size > 0 && other.nums.size > 0 && !shares(reference.nums, other.nums)) {
    return { verdict: "excluded", reason: "model" };
  }
  if (!sameSet(reference.line, other.line)) return { verdict: "excluded", reason: "model_line" };
  if (
    reference.capacities.size > 0 &&
    other.capacities.size > 0 &&
    !sameSet(reference.capacities, other.capacities)
  ) {
    return { verdict: "excluded", reason: "capacity" };
  }
  if (
    reference.volumes.size > 0 &&
    other.volumes.size > 0 &&
    !sameSet(reference.volumes, other.volumes)
  ) {
    return { verdict: "excluded", reason: "volume" };
  }
  const unverified = (reference.capacities.size === 0) !== (other.capacities.size === 0);
  const otherColors = other.color !== null ? [other.color] : other.colors;
  // Çok renkli başlık referans rengi HİÇ anmıyorsa başka renktir; anıyorsa yalnız doğrulanamaz kalır.
  if (
    reference.color !== null &&
    otherColors.length > 0 &&
    !otherColors.includes(reference.color)
  ) {
    return { verdict: "color_differs", unverified };
  }
  if (reference.color !== null && other.colorAmbiguous)
    return { verdict: "match", unverified: true };
  return { verdict: "match", unverified };
}

/** Listedeki başlıkta eksik olan alanlar, mağazanın kendi başlığından tamamlanır (yalnız boşsa). */
export function mergeLiveVariant(listing: LiveVariant, own: LiveVariant | null): LiveVariant {
  if (own === null) return listing;
  return {
    capacities: listing.capacities.size > 0 ? listing.capacities : own.capacities,
    volumes: listing.volumes.size > 0 ? listing.volumes : own.volumes,
    color: listing.color ?? own.color,
    colors: [],
    colorAmbiguous: false,
    nums: listing.nums.size > 0 ? listing.nums : own.nums,
    line: listing.line,
  };
}
