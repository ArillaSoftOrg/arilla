/**
 * Harici (canlı internet) ürünlerle sohbet içi takip akışı (karar 0322/0324): SAF ve deterministik; DB, ağ ve MODEL YOK.
 *
 * Kapsam: bir internet sonuç görünümü (`LiveChatCard[]`) üzerinde (1) takip mesajını sınıflama ("ilk ikisini karşılaştır",
 * "hangisini almalıyım", "siyah olanları göster", "3000 TL altında olsun"), (2) renk/bütçe süzgeci, (3) katalog-harici ve
 * harici-harici karşılaştırma satırları, (4) modelsiz dürüst fiyat özeti.
 *
 * Kurallar:
 * - Yalnız MEVCUT kanıttan konuşulur: başlık, mağaza, listedeki fiyat. Başlıkta olmayan renk/kapasite/model/stok BİLİNMİYOR
 *   diye yazılır, uydurulmaz. Fiyat farkı sunucuda hesaplanır.
 * - Kimlikler ayrıdır: katalog `{kind:"catalog", productId}`, harici `{kind:"live", ref}`. Sahte `productId`/`offer_id` YOKTUR.
 * - Veri yetersizse yeni arama BAŞLATILMAZ; kullanıcıya yeniden aramayı kendisi isteyebileceği söylenir.
 */

import { normalizeQueryText } from "../search/normalize.ts";
import { extractPricePatterns } from "../search/price-patterns.ts";
import { compareLiveVariant, extractLiveVariant } from "../web-search/live-variant.ts";
import { asciiFold, extractFeatures } from "../web-search/query.ts";
import { parseComparison } from "./compare-intent.ts";
import type { AdvisorInput, LiveChatCard } from "./live-chat.ts";
import { matchesOption } from "./safe-compare.ts";

// ---------------------------------------------------------------------------
// Kimlik ve takip sınıflaması
// ---------------------------------------------------------------------------

/** Katalog ve harici kimlikler AYRI uzaydadır; birbirinin yerine kullanılamaz. */
export type CompareId = { kind: "catalog"; productId: number } | { kind: "live"; ref: string };

export type RefScope = "live" | "catalog";
export interface RefSpec {
  scope: RefScope | null;
  /** 1 tabanlı sıra; `-1` = son. */
  index: number;
}

export type LiveFollowUp =
  | { kind: "compare"; specs: RefSpec[]; names: string[]; evaluate: boolean }
  | {
      kind: "advice";
      focus: "price" | "choice";
      /** Mesaj katalogu da anıyor ("katalogdakilerle birlikte"): katalog ürünleri değerlendirmeye girer. */
      includeCatalog: boolean;
    }
  | { kind: "filter"; colors: string[]; minTl: number | null; maxTl: number | null }
  /** "alternatif modelleri göster": ana sonuçtan ayrılan farklı model/nesil/varyantlar (oturumdan; sağlayıcıya gidilmez). */
  | { kind: "alternatives" };

const fold = (text: string): string => asciiFold(text).replace(/\s+/g, " ").trim();

const COMPARE_VERB =
  /(?<![a-z0-9])(karsilastir\p{L}*|kiyasla\p{L}*|farki|farklari|fark ne)(?![a-z0-9])/u;
const CHOICE =
  /(?<![a-z0-9])(hangisi\p{L}*\s+(?:daha\s+)?(?:iyi|mantikli|uygun)|hangisi\p{L}*\s+(?:al|tercih|oner)\p{L}*|hangisini\s+\p{L}*|ne\s+(?:alayim|onerirsin)|mantikli\s+secenek\p{L}*|oner\p{L}*|tavsiye\p{L}*|hangisi)(?![a-z0-9])/u;
const PRICE_Q = /(?<![a-z0-9])hangisi\p{L}*\s+(?:daha\s+)?(?:ucuz|pahali|dusuk|yuksek)\p{L}*/u;
/** Karşılaştırmaya EK olarak değerlendirme/tavsiye isteniyor mu (model çağrısı yalnız bu durumda). */
const EVALUATE =
  /(?<![a-z0-9])(degerlendir\p{L}*|yorumla\p{L}*|oner\p{L}*|tavsiye\p{L}*|hangisi\p{L}*\s+(?:daha\s+)?(?:iyi|mantikli|uygun)|hangisini\s+\p{L}+|mantikli)(?![a-z0-9])/u;
const WANTS_CATALOG = /(?<![a-z0-9])katalog\p{L}*/u;
const COLOR_WORDS = /(?<![a-z0-9])(renk\p{L}*)(?![a-z0-9])/u;

/** Filtre cümlesinin ürün OLMAYAN sözcükleri; kalan sözcük varsa yeni bir ürün istenmiş olabilir -> süzgeç değildir. */
const FILTER_FILLER = new Set(
  (
    "goster gosterir listele olsun olan olani olanlar olanlari olanlarini sadece yalniz yalnizca bana butce butcem fiyat " +
    "tl try lira de da bir lutfen istiyorum isterim renk rengi renkte renginde ustunde altinda uzeri alti ust arasi arasinda " +
    "ve ile ya veya olmali olsa mi mu daha filtrele sirala ara bul getir sonuc sonuclar urun urunler urunleri bunlari icinde " +
    "icinden sec secer misin musun mumkunse"
  ).split(" "),
);

const COUNT_WORDS: Record<string, number> = { iki: 2, uc: 3, dort: 4 };

function ordinalIndex(word: string): number {
  if (word.startsWith("ilk") || word.startsWith("birinci")) return 1;
  if (word.startsWith("ikinci")) return 2;
  if (word.startsWith("ucuncu")) return 3;
  if (word.startsWith("dorduncu")) return 4;
  if (word.startsWith("besinci")) return 5;
  if (word.startsWith("sonuncu") || word === "son" || word === "sonu" || word === "sonuyu")
    return -1;
  return 0;
}

/** "ilk ikisini" -> [1,2]; "ilk üçünü" -> [1,2,3]. */
function firstN(folded: string): RefSpec[] | null {
  const m = /(?<![a-z0-9])ilk\s+(iki|uc|dort)\p{L}*/u.exec(folded);
  if (!m) return null;
  const n = COUNT_WORDS[m[1] as string] ?? 0;
  return Array.from({ length: n }, (_, i) => ({ scope: null, index: i + 1 }));
}

/**
 * Sıra göndermelerini çıkarır. Kapsam ("katalogdaki", "internetteki") sıradan ÖNCE ya da hemen yanında gelir ve sonraki
 * göndermeye taşınır; belirtilmezse `null` (görünümün kendi kapsamı).
 */
export function parseRefSpecs(text: string): RefSpec[] {
  const folded = fold(text);
  const first = firstN(folded);
  if (first) {
    const scope = /(?<![a-z0-9])katalog\p{L}*/u.test(folded)
      ? "catalog"
      : /(?<![a-z0-9])(internet\p{L}*|canli)/u.test(folded)
        ? "live"
        : null;
    return first.map((s) => ({ ...s, scope }));
  }
  const specs: RefSpec[] = [];
  let scope: RefScope | null = null;
  const re =
    /(?<![a-z0-9])(katalog\p{L}*|internet\p{L}*|canli)|(?<![a-z0-9])(ilk\p{L}*|birinci\p{L}*|ikinci\p{L}*|ucuncu\p{L}*|dorduncu\p{L}*|besinci\p{L}*|sonuncu\p{L}*|son(?:u|uyu)?)(?![a-z0-9])|(?<![a-z0-9])(\d)\s*\.?(?:\s*(?:urun|sira))?(?![a-z0-9])/gu;
  for (const m of folded.matchAll(re)) {
    if (m[1]) {
      scope = m[1].startsWith("katalog") ? "catalog" : "live";
    } else if (m[2]) {
      specs.push({ scope, index: ordinalIndex(m[2]) });
    } else if (m[3]) {
      const n = Number(m[3]);
      if (n >= 1 && n <= 8) specs.push({ scope, index: n });
    }
  }
  return specs.filter((s) => s.index !== 0);
}

/** "3000 TL altında" -> "3000 TL altı": mevcut fiyat kalıpları (`extractPricePatterns`) yalnız "altı" biçimini tanır. */
const underForm = (text: string): string => text.replace(/alt[ıi]nda/giu, "altı");

function priceBounds(text: string): { minTl: number | null; maxTl: number | null } {
  const norm = underForm(normalizeQueryText(text));
  let minTl: number | null = null;
  let maxTl: number | null = null;
  for (const match of extractPricePatterns(norm)) {
    if (match.priceMin !== undefined) minTl = Math.floor(match.priceMin / 100);
    if (match.priceMax !== undefined) maxTl = Math.floor(match.priceMax / 100);
  }
  const above =
    /(\d[\d.]*)\s*(?:tl|₺|try)?\s*(?:üst[üu](?:nde)?|üzer[iı]\p{L}*|ustu(?:nde)?|uzeri\p{L}*)/iu.exec(
      norm,
    );
  if (above && minTl === null) minTl = Number.parseInt((above[1] ?? "").replace(/\./g, ""), 10);
  return { minTl, maxTl };
}

/**
 * Takip mesajını sınıflar; harici sonuç görünümüyle ilgisi yoksa `null` (normal sohbet akışı sürer). Yeni ürün adı geçen
 * mesaj ("internette iPhone 17 ara", "samsung telefon") ASLA süzgeç sayılmaz.
 */
const ALTERNATIVES =
  /(?<![a-z0-9])(alternatif\p{L}*|diger model\p{L}*|baska model\p{L}*|farkli model\p{L}*|diger nesil\p{L}*|baska nesil\p{L}*|diger varyant\p{L}*|farkli varyant\p{L}*|diger versiyon\p{L}*)(?![a-z0-9])/u;

export function classifyLiveFollowUp(text: string): LiveFollowUp | null {
  const folded = fold(text);
  if (folded.length < 2 || folded.length > 300) return null;

  if (COMPARE_VERB.test(folded)) {
    const options = parseComparison(text) ?? [];
    return {
      kind: "compare",
      specs: parseRefSpecs(text),
      names: options,
      evaluate: EVALUATE.test(folded),
    };
  }
  if (ALTERNATIVES.test(folded)) return { kind: "alternatives" };
  const includeCatalog = WANTS_CATALOG.test(folded);
  if (PRICE_Q.test(folded)) return { kind: "advice", focus: "price", includeCatalog };
  if ((CHOICE.test(folded) || EVALUATE.test(folded)) && !COLOR_WORDS.test(folded)) {
    return { kind: "advice", focus: "choice", includeCatalog };
  }

  const { minTl, maxTl } = priceBounds(text);
  const colors = [...new Set(extractFeatures(text).colors)];
  if (minTl === null && maxTl === null && colors.length === 0) return null;
  // Kalan sözcük yoksa süzgeçtir; varsa yeni ürün/başka niyet olabilir.
  let rest = underForm(normalizeQueryText(text));
  for (const match of [...extractPricePatterns(rest)].reverse()) {
    rest = `${rest.slice(0, match.start)} ${rest.slice(match.end)}`;
  }
  rest = rest.replace(/\d[\d.]*\s*(?:tl|₺|try)?\s*(?:üst[üu](?:nde)?|üzer[iı]\p{L}*)/giu, " ");
  const leftover = rest
    .split(/[^\p{L}\p{N}]+/u)
    .map((t) => asciiFold(t))
    .filter((t) => t !== "" && !/^\d+$/.test(t) && !FILTER_FILLER.has(t))
    .filter((t) => extractFeatures(t).colors.length === 0);
  if (leftover.length > 0) return null;
  return { kind: "filter", colors, minTl, maxTl };
}

// ---------------------------------------------------------------------------
// Süzgeç (harici görünüm; yeni arama YOK)
// ---------------------------------------------------------------------------

export interface LiveFilter {
  colors: string[];
  minTl: number | null;
  maxTl: number | null;
}

export interface FilterOutcome {
  kept: LiveChatCard[];
  /** Başlıkta renk adı olmadığı için renk süzgecinde DOĞRULANAMAYAN kart sayısı (uydurma eşleşme yok). */
  colorUnknown: number;
  /** Fiyatı olmayan, bütçe süzgecinde elenen kart sayısı. */
  priceUnknown: number;
}

const COLOR_ALIASES: Record<string, string> = {
  siyah: "siyah",
  beyaz: "beyaz",
  mavi: "mavi",
  kirmizi: "kirmizi",
  yesil: "yesil",
  gri: "gri",
  pembe: "pembe",
  mor: "mor",
  sari: "sari",
  turuncu: "turuncu",
  gumus: "gumus",
  altin: "altin",
  lacivert: "lacivert",
};

/**
 * Kart başlıklarına renk ve bütçe uygular. Başlıkta renk adı geçmeyen kart renk süzgecinde elenir ve SAYILIR
 * (`colorUnknown`): "siyah mı bilinmiyor" ile "siyah değil" ayrı tutulur ve kullanıcıya söylenir.
 */
export function filterLiveCards(cards: readonly LiveChatCard[], filter: LiveFilter): FilterOutcome {
  const wanted = filter.colors.map((c) => COLOR_ALIASES[fold(c)] ?? fold(c));
  let colorUnknown = 0;
  let priceUnknown = 0;
  const kept: LiveChatCard[] = [];
  for (const card of cards) {
    if (wanted.length > 0) {
      const have = extractLiveVariant(card.title).colors.map((c) => fold(c));
      if (have.length === 0) {
        colorUnknown++;
        continue;
      }
      if (
        !wanted.some((w) =>
          have.some((h) => h === w || h.endsWith(` ${w}`) || h.startsWith(`${w} `)),
        )
      ) {
        continue;
      }
    }
    if (filter.minTl !== null || filter.maxTl !== null) {
      if (card.priceKurus === null) {
        priceUnknown++;
        continue;
      }
      if (filter.maxTl !== null && card.priceKurus > filter.maxTl * 100) continue;
      if (filter.minTl !== null && card.priceKurus < filter.minTl * 100) continue;
    }
    kept.push(card);
  }
  return { kept, colorUnknown, priceUnknown };
}

// ---------------------------------------------------------------------------
// Karşılaştırma satırları
// ---------------------------------------------------------------------------

export interface CompareSource {
  id: CompareId;
  title: string;
  brand: string | null;
  sellers: string[];
  /** Kuruş. */
  priceKurus: number | null;
  /** Katalog fiyatı güncel kayıttan; harici fiyat mağaza LİSTESİNDEN (doğrulanmamış). */
  priceTrust: "catalog" | "listed";
  priceApprox?: boolean;
}

export interface CompareFact {
  key: "capacity" | "volume" | "color" | "line" | "model";
  label: string;
  /** `null` = başlıkta yok, BİLİNMİYOR. */
  value: string | null;
}

export interface CompareRow extends CompareSource {
  facts: CompareFact[];
}

export interface LiveComparison {
  rows: CompareRow[];
  mixed: boolean;
  /** Sunucuda hesaplanan fark: yalnız iki satırın da fiyatı varsa. */
  priceGap: { lowerIndex: number; gapKurus: number } | null;
  differences: string[];
  unknowns: string[];
  notes: string[];
}

const fmtCapacity = (gb: number): string =>
  gb >= 1024 && gb % 1024 === 0 ? `${gb / 1024} TB` : `${gb} GB`;

function factsOf(title: string): CompareFact[] {
  const v = extractLiveVariant(title);
  return [
    {
      key: "capacity",
      label: "Kapasite",
      value:
        v.capacities.size > 0
          ? [...v.capacities]
              .sort((a, b) => a - b)
              .map(fmtCapacity)
              .join(" / ")
          : null,
    },
    {
      key: "volume",
      label: "Hacim",
      value:
        v.volumes.size > 0
          ? [...v.volumes]
              .sort((a, b) => a - b)
              .map((ml) => `${ml} ml`)
              .join(" / ")
          : null,
    },
    { key: "color", label: "Renk", value: v.colors.length > 0 ? v.colors.join(" / ") : null },
    { key: "line", label: "Sınıf", value: v.line.size > 0 ? [...v.line].sort().join(" / ") : null },
    {
      key: "model",
      label: "Model işareti",
      value: v.nums.size > 0 ? [...v.nums].sort().join(" / ") : null,
    },
  ];
}

export const COMPARE_MIN = 2;
export const COMPARE_MAX = 3;

/**
 * Seçilen kaynaklardan karşılaştırma. Olgular yalnız BAŞLIKTAN çıkarılır ("başlıktan" ibaresiyle gösterilir); bir satırda
 * olup diğerinde olmayan olgu "bilinmiyor"dur, fark sayılmaz. Hiçbir teknik özellik, stok ya da varyant eklenmez.
 */
export function buildLiveComparison(sources: readonly CompareSource[]): LiveComparison | null {
  if (sources.length < COMPARE_MIN || sources.length > COMPARE_MAX) return null;
  const rows: CompareRow[] = sources.map((s) => ({ ...s, facts: factsOf(s.title) }));
  const mixed = new Set(rows.map((r) => r.id.kind)).size > 1;

  const differences: string[] = [];
  const unknowns: string[] = [];
  for (const key of ["capacity", "volume", "color", "line", "model"] as const) {
    const values = rows.map((r) => r.facts.find((f) => f.key === key)?.value ?? null);
    const known = values.filter((v): v is string => v !== null);
    const label = rows[0]?.facts.find((f) => f.key === key)?.label ?? key;
    if (known.length === 0) continue;
    if (known.length < rows.length) {
      unknowns.push(
        `${label} bilgisi ${rows.length - known.length} üründe başlıkta yok; bilinmiyor.`,
      );
    }
    if (new Set(known).size > 1) differences.push(`${label}: ${known.join(" ile ")}`);
  }

  let priceGap: LiveComparison["priceGap"] = null;
  const [a, b] = rows.map((r) => r.priceKurus);
  if (
    rows.length === 2 &&
    a !== null &&
    a !== undefined &&
    b !== null &&
    b !== undefined &&
    a !== b
  ) {
    priceGap = { lowerIndex: a < b ? 0 : 1, gapKurus: Math.abs(a - b) };
  }

  const notes: string[] = [];
  if (rows.some((r) => r.priceKurus === null))
    notes.push("Bazı ürünlerin fiyatı doğrulanamadı; fiyat farkı hesaplanmadı.");
  if (mixed) {
    notes.push(
      "Katalog fiyatı güncel kayıttan, internet fiyatı mağaza listesinden geliyor ve doğrulanmadı; ikisini aynı güvenle karşılaştıramazsın.",
    );
  }
  // Varyant çelişkisi (kapasite/model/sınıf) farklı ürün olabileceğini gösterir.
  const first = extractLiveVariant(rows[0]?.title ?? "");
  for (const other of rows.slice(1)) {
    const verdict = compareLiveVariant(first, extractLiveVariant(other.title));
    if (verdict.verdict === "excluded") {
      notes.push(
        "Başlıklara göre bu ürünler aynı model ya da varyant olmayabilir; fark bundan kaynaklanabilir.",
      );
      break;
    }
  }
  notes.push(
    "Teknik özellikler (işlemci, ekran, pil gibi) bu sonuçlarda bulunmuyor; karşılaştırma başlık, mağaza ve fiyatla sınırlı.",
  );
  return { rows, mixed, priceGap, differences, unknowns, notes };
}

export function liveCardSource(card: LiveChatCard): CompareSource {
  return {
    id: { kind: "live", ref: card.ref },
    title: card.title,
    brand: null,
    sellers: card.sellers,
    priceKurus: card.priceKurus,
    priceTrust: "listed",
  };
}

// ---------------------------------------------------------------------------
// Göndermeleri çözme
// ---------------------------------------------------------------------------

export type ResolveFailure = "need_refs" | "no_catalog" | "out_of_range" | "too_many";

export type ResolveOutcome =
  | { ok: true; sources: CompareSource[] }
  | { ok: false; reason: ResolveFailure };

/**
 * Karşılaştırılacak kaynakları seçer: sıra göndermeleri ("ilk ikisi", "katalogdaki ilk ile internetteki ikinci") ya da
 * ürün adları (başlıkla eşleşme). Belirsizse/çözülemezse neden döner; tahmin edilmez.
 */
export function resolveCompareSources(
  follow: Extract<LiveFollowUp, { kind: "compare" }>,
  live: readonly LiveChatCard[],
  catalog: readonly CompareSource[],
): ResolveOutcome {
  const picked: CompareSource[] = [];
  const add = (source: CompareSource) => {
    const key = JSON.stringify(source.id);
    if (!picked.some((p) => JSON.stringify(p.id) === key)) picked.push(source);
  };

  if (follow.specs.length > 0) {
    for (const spec of follow.specs) {
      const scope: RefScope = spec.scope ?? "live";
      const pool: readonly CompareSource[] = scope === "live" ? live.map(liveCardSource) : catalog;
      if (scope === "catalog" && catalog.length === 0) return { ok: false, reason: "no_catalog" };
      const at = spec.index === -1 ? pool.length - 1 : spec.index - 1;
      const found = pool[at];
      if (!found) return { ok: false, reason: "out_of_range" };
      add(found);
    }
  } else if (follow.names.length >= 2) {
    for (const name of follow.names) {
      const matches = live.filter((card) => matchesOption(name, card.title));
      if (matches.length !== 1) return { ok: false, reason: "need_refs" };
      add(liveCardSource(matches[0] as LiveChatCard));
    }
  } else if (live.length === 2) {
    // "ikisini karşılaştır": görünümde tam iki ürün varsa belirsizlik yoktur.
    for (const card of live) add(liveCardSource(card));
  } else {
    return { ok: false, reason: "need_refs" };
  }
  if (picked.length < COMPARE_MIN) return { ok: false, reason: "need_refs" };
  if (picked.length > COMPARE_MAX) return { ok: false, reason: "too_many" };
  return { ok: true, sources: picked };
}

// ---------------------------------------------------------------------------
// Modelsiz dürüst fiyat özeti ("hangisini almalıyım", "hangisi daha ucuz")
// ---------------------------------------------------------------------------

export interface LiveAdviceFacts {
  count: number;
  pricedCount: number;
  lowest: { ref: string; title: string; priceKurus: number; sellers: string[] } | null;
  highest: { ref: string; title: string; priceKurus: number } | null;
  /** Sunucuda hesaplanan en yüksek ile en düşük fiyat farkı (kuruş); en az iki fiyatlı ürün varsa. */
  spreadKurus: number | null;
  notes: string[];
}

/**
 * Teknik özellik olmadan "en iyi" ilan edilemez: yalnız doğrulanabilir olgular (en düşük/en yüksek listelenmiş fiyat,
 * mağaza sayısı) verilir ve eksik bilgi açıkça söylenir. Model çağrısı yoktur.
 */
export function buildLiveAdviceFacts(cards: readonly LiveChatCard[]): LiveAdviceFacts {
  const priced = cards.filter(
    (c): c is LiveChatCard & { priceKurus: number } => c.priceKurus !== null,
  );
  const sorted = [...priced].sort((a, b) => a.priceKurus - b.priceKurus);
  const low = sorted[0];
  const high = sorted.at(-1);
  const notes = [
    "Bu sonuçlarda teknik özellik, kullanıcı yorumu ve stok bilgisi yok; bu yüzden bir ürünü diğerinden daha iyi ilan edemem.",
    "Fiyatlar mağaza listesinden alındı ve doğrulanmadı.",
  ];
  if (priced.length < cards.length)
    notes.push(`${cards.length - priced.length} ürünün fiyatı doğrulanamadı.`);
  return {
    count: cards.length,
    pricedCount: priced.length,
    lowest: low
      ? { ref: low.ref, title: low.title, priceKurus: low.priceKurus, sellers: low.sellers }
      : null,
    highest:
      high && high !== low
        ? { ref: high.ref, title: high.title, priceKurus: high.priceKurus }
        : null,
    spreadKurus: low && high && high !== low ? high.priceKurus - low.priceKurus : null,
    notes,
  };
}

// ---------------------------------------------------------------------------
// Katalog kaynakları (mevcut katalog sonuç görünümü; gerçek `product.id`)
// ---------------------------------------------------------------------------

/** Katalog sonuç kartı alanları (yapısal: `SearchResultItem` uyar). */
export interface CatalogCardLike {
  productId: number;
  title: string;
  brandName: string | null;
  merchantName?: string | null;
  /** Kuruş; yurt dışı tekliflerde kurla çevrilmiş YAKLAŞIK TL. */
  minPrice: number | null;
  foreignPrice?: object | null;
}

/** Katalog ürünleri karşılaştırmaya GERÇEK `productId` ile girer; fiyat güveni "catalog"dur (güncel kayıt). */
export function catalogCompareSources(items: readonly CatalogCardLike[]): CompareSource[] {
  return items.slice(0, 8).map((item) => ({
    id: { kind: "catalog", productId: item.productId },
    title: item.title,
    brand: item.brandName,
    sellers: item.merchantName ? [item.merchantName] : [],
    priceKurus: item.minPrice,
    priceTrust: "catalog",
    ...(item.foreignPrice ? { priceApprox: true } : {}),
  }));
}

/** Değerlendirme girdisi: katalog ya da harici kaynak (yalnız başlık, mağaza, fiyat; kimlik ayrı). */
export function compareSourceToEvidenceInput(source: CompareSource): AdvisorInput {
  return source.id.kind === "catalog"
    ? {
        source: "catalog",
        productId: source.id.productId,
        title: source.title,
        brand: source.brand,
        sellers: source.sellers,
        priceKurus: source.priceKurus,
        priceApprox: source.priceApprox === true,
      }
    : {
        source: "live_web",
        ref: source.id.ref,
        title: source.title,
        sellers: source.sellers,
        priceKurus: source.priceKurus,
        priceTrust: "listed",
        fit: "fit",
      };
}
