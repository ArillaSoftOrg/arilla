/**
 * Danışman ürün kanıtı bağlamı (karar 0302). Mevcut Product Intelligence tablolarını (0144 `product_attribute`,
 * 0147 `source_product_identity`, 0148 `source_product_description`) OKUR; yeni veri sistemi kurmaz ve
 * hiçbirine yazmaz. Her ürün için modele verilen her bilgi bir `ref` ile adreslenir (`title`, `price`,
 * `brand`, `store`, `offers`, `spec:<anahtar>`, `desc`, `model_code`); model bir iddiayı yalnız bu
 * adreslerden birine bağlayabilir ve sunucu alıntıyı kanıt metniyle karşılaştırır.
 *
 * Bütün ürünler zengin veriye sahip DEĞİLDİR (üretimde yapılandırılmış kanıt azdır): `tier` kanıt kapsamını
 * söyler ve cevap derinliği buna göre ayarlanır. Mağaza açıklaması GÜVENİLMEYEN veridir: talimata benzeyen
 * satırlar atılır, çelişkili açıklama (özelliklerle uyuşmayan) hiç verilmez.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";

/** Modele giden en çok ürün (kimlik uzayı `p1..pN`). */
export const ADVISOR_ITEM_LIMIT = 12;
/** Sıralamada öndeki bu kadar aday her zaman girer (karar 0356). */
const RANKED_SLOTS = 4;
const RANKED_FILL = 8;
/** Üründe modele verilen en çok özellik ve açıklama uzunluğu. */
export const ADVISOR_SPEC_LIMIT = 14;
export const ADVISOR_DESCRIPTION_CHARS = 700;

export interface AdvisorItem {
  productId: number;
  slug: string;
  title: string;
  brandName: string | null;
  merchantName?: string | null;
  /** Kuruş. */
  minPrice: number | null;
  offerCount?: number | null;
  /** Yurt dışı teklif: `minPrice` kurla çevrilmiş YAKLAŞIK TL'dir (karar 0129). */
  foreignPrice?: { fxDate?: string | null } | null;
}

export interface EvidenceSpec {
  key: string;
  label: string;
  /** Kullanıcıya/modele gösterilen değer ("16 GB", "50 / 60 Hz"). */
  value: string;
  /** Sayısal karşılaştırma için: kesin değer ya da alt sınır; aralık/alternatifte `null`. */
  comparable: number | null;
  unit: string | null;
}

export interface ProductEvidence {
  id: string;
  /**
   * Katalog ürün kimliği. Harici (canlı internet) ürünlerde `null`: sahte kimlik ÜRETİLMEZ (karar 0322/0323); harici
   * ürün `liveRef` (`lr_…`) ile adreslenir.
   */
  productId: number | null;
  /** Kaynak: yoksa katalog. `live_web` = harici internet ürünü (fiyat mağaza LİSTESİNDEN, doğrulanmış değil). */
  source?: "catalog" | "live_web";
  /** Yalnız `live_web`: sohbete bağlı opak referans. */
  liveRef?: string | null;
  slug: string;
  title: string;
  brand: string | null;
  store: string | null;
  priceTry: number | null;
  priceApprox: boolean;
  priceDate: string | null;
  offers: number | null;
  specs: EvidenceSpec[];
  /** Temizlenmiş mağaza açıklaması (GÜVENİLMEYEN veri); yoksa/çelişkiliyse `null`. */
  description: string | null;
  modelCode: string | null;
  configuration: Record<string, string>;
  flags: string[];
}

export type EvidenceTier = "rich" | "partial" | "title_only";

/** Kullanıcının GÖRDÜĞÜ tüm listenin (adaylar dahil) sunucu hesaplı özeti: aralık iddiası buna karşı doğrulanır. */
export interface ShownStats {
  count: number;
  minPriceTry: number | null;
  maxPriceTry: number | null;
}

/** Kullanıcının açık bütçe koşulu (TL; arama niyetinden, sunucu verisi): hesaplanan iddialar bunu kullanır. */
export interface UserBudget {
  minTry: number | null;
  maxTry: number | null;
}

export interface EvidenceContext {
  items: ProductEvidence[];
  tier: EvidenceTier;
  shown?: ShownStats;
  budget?: UserBudget;
}

export interface Enrichment {
  specs: EvidenceSpec[];
  description: string | null;
  descriptionConflict: boolean;
  modelCode: string | null;
  modelCodeBasis: string | null;
  configuration: Record<string, string>;
  identityStatus: string | null;
}

const UNIT_LABEL: Record<string, string> = {
  gb: "GB",
  inch: "inç",
  hz: "Hz",
  ghz: "GHz",
  mah: "mAh",
  w: "W",
  v: "V",
  cm: "cm",
  m: "m",
  kg: "kg",
  l: "L",
  ml: "ml",
  months: "ay",
  min: "dk",
  mp: "MP",
  db: "dB",
  rpm: "devir/dk",
  count: "",
};

function fmt(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)));
}

export type AttributeRow = {
  attribute_key: string;
  label_tr: string;
  value_kind: string | null;
  value_text: string | null;
  value_number: string | number | null;
  value_number_max: string | number | null;
  bound: string | null;
  unit: string | null;
  value_bool: boolean | null;
  value_tokens: string[] | null;
  /** node-postgres `numeric[]` değerini metin ("{50,60}") olarak döndürür; ikisi de kabul edilir. */
  value_alternatives: Array<string | number> | string | null;
};

/** Normalize özellik satırı -> kanıt özelliği (anlam: kesin / aralık / alternatif / sınır korunur). */
function numericArray(value: AttributeRow["value_alternatives"]): number[] {
  if (value === null) return [];
  const parts = Array.isArray(value) ? value : value.replace(/[{}"]/g, "").split(",");
  return parts.map((part) => Number(part)).filter((n) => Number.isFinite(n));
}

export function specFromRow(row: AttributeRow): EvidenceSpec | null {
  const unit = row.unit ? (UNIT_LABEL[row.unit] ?? row.unit) : "";
  const suffix = unit ? ` ${unit}` : "";
  const base = { key: row.attribute_key, label: row.label_tr, unit: row.unit };
  const number = row.value_number === null ? null : Number(row.value_number);
  const max = row.value_number_max === null ? null : Number(row.value_number_max);
  const alternatives = numericArray(row.value_alternatives);
  if (alternatives.length >= 2) {
    const values = alternatives.map((n) => fmt(n)).join(" / ");
    return { ...base, value: `${values}${suffix}`, comparable: null };
  }
  if (number !== null && Number.isFinite(number)) {
    if (row.bound === "min") {
      return { ...base, value: `en az ${fmt(number)}${suffix}`, comparable: null };
    }
    if (row.bound === "max") {
      return { ...base, value: `en çok ${fmt(number)}${suffix}`, comparable: null };
    }
    if (max !== null && Number.isFinite(max)) {
      return { ...base, value: `${fmt(number)}–${fmt(max)}${suffix}`, comparable: null };
    }
    return { ...base, value: `${fmt(number)}${suffix}`, comparable: number };
  }
  if (row.value_bool !== null) {
    return { ...base, value: row.value_bool ? "var" : "yok", comparable: null };
  }
  if (row.value_tokens && row.value_tokens.length > 0) {
    return { ...base, value: row.value_tokens.join(", "), comparable: null };
  }
  if (row.value_text) return { ...base, value: row.value_text, comparable: null };
  return null;
}

/** Talimata benzeyen satırlar (mağaza metni model davranışını değiştiremez). */
const INJECTION_RE =
  /(?:ignore|disregard|forget|override|system prompt|as an ai|you are|önceki talimat|talimat\p{L}*|sistem (?:mesaj|istem)\p{L}*|yukarıdaki|bu kuralları|yapay zeka|asistan\p{L}*|model olarak|cevap(?:la|ını)|öner(?:in|iniz) (?:bu|bizi)|sadece bu ürünü)/iu;

/** Açıklamayı kısaltır: talimat benzeri ve reklam satırları atılır, uzunluk sınırlanır. */
export function sanitizeDescription(text: string | null | undefined): string | null {
  if (!text) return null;
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !INJECTION_RE.test(line));
  const joined = lines.join(" ").replace(/\s+/g, " ").trim();
  if (joined.length < 30) return null;
  return joined.length > ADVISOR_DESCRIPTION_CHARS
    ? `${joined.slice(0, ADVISOR_DESCRIPTION_CHARS).trimEnd()}…`
    : joined;
}

export function evidenceTier(items: readonly ProductEvidence[]): EvidenceTier {
  const rich = items.filter((item) => item.specs.length >= 3).length;
  if (rich >= 2) return "rich";
  const any = items.some(
    (item) =>
      item.specs.length > 0 || item.description !== null || Object.keys(item.configuration).length,
  );
  return any ? "partial" : "title_only";
}

const titleTokens = (title: string): Set<string> =>
  new Set(
    title
      .toLocaleLowerCase("tr")
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean),
  );

const hasDigit = (token: string) => /\p{N}/u.test(token);

/** Aynı ilanın renk/yazım varyantı sayılacak başlık benzerliği (Jaccard). */
const NEAR_DUPLICATE_TITLE = 0.8;

/** Aynı modelin ilanları: marka + başlıktaki rakamlı sözcükler. Rakam yoksa grup yok. */
function modelKey(item: AdvisorItem): string | null {
  const numeric = [...titleTokens(item.title)].filter(hasDigit).sort().join("|");
  return numeric ? `${item.brandName?.toLocaleLowerCase("tr") ?? ""}#${numeric}` : null;
}

/**
 * Modele giden adaylar (karar 0356): gösterilen listenin TAMAMI taranır. Neredeyse aynı başlıklı ilanlar
 * tek sayılır, ama daha düşük fiyatlı olan yerine geçer. Öndeki `RANKED_SLOTS` aday her zaman girer;
 * sonra aynı modelin daha düşük fiyatlı ilanları ve listenin en düşük fiyatlısı, kalan yer sıralamayla.
 * Çıktı gösterim sırasındadır; kullanıcının gördüğü liste ve `shown` özeti etkilenmez.
 */
export function selectAdvisorCandidates(items: readonly AdvisorItem[]): AdvisorItem[] {
  const price = (item: AdvisorItem) =>
    item.minPrice !== null && item.minPrice > 0 ? item.minPrice : Number.POSITIVE_INFINITY;
  const unique: { item: AdvisorItem; tokens: Set<string>; at: number }[] = [];
  items.forEach((item, at) => {
    const tokens = titleTokens(item.title);
    const numeric = [...tokens].filter(hasDigit).sort().join("|");
    const same = unique.find(({ tokens: other }) => {
      if ([...other].filter(hasDigit).sort().join("|") !== numeric) return false;
      let shared = 0;
      for (const token of tokens) if (other.has(token)) shared += 1;
      const union = tokens.size + other.size - shared;
      return union > 0 && shared / union >= NEAR_DUPLICATE_TITLE;
    });
    if (!same) unique.push({ item, tokens, at });
    else if (price(item) < price(same.item)) same.item = item;
  });

  const picked = new Set(unique.slice(0, RANKED_SLOTS));
  const lowest = new Map<string, number>();
  for (const entry of picked) {
    const key = modelKey(entry.item);
    if (key)
      lowest.set(key, Math.min(lowest.get(key) ?? Number.POSITIVE_INFINITY, price(entry.item)));
  }
  const add = (entry: (typeof unique)[number] | undefined) => {
    if (entry && picked.size < ADVISOR_ITEM_LIMIT) picked.add(entry);
  };
  // Aynı modelin daha düşük fiyatlı ilanı: en çok kazandırandan başlayarak.
  unique
    .flatMap((entry) => {
      const key = modelKey(entry.item);
      const best = key ? lowest.get(key) : undefined;
      return !picked.has(entry) && best !== undefined && price(entry.item) < best
        ? [{ entry, saving: best - price(entry.item) }]
        : [];
    })
    .sort((a, b) => b.saving - a.saving)
    .forEach(({ entry }) => {
      add(entry);
    });
  const cheapest = [...unique].sort((a, b) => price(a.item) - price(b.item))[0];
  add(cheapest);
  for (const entry of unique) {
    if (picked.size >= RANKED_FILL) break;
    picked.add(entry);
  }
  return [...picked].sort((a, b) => a.at - b.at).map(({ item }) => item);
}

/** Saf: sonuç kartları + (varsa) zenginleştirme -> kanıt bağlamı. Fiyat kartta gösterilenle AYNIDIR. */
export function buildEvidence(
  items: readonly AdvisorItem[],
  enrichment: ReadonlyMap<number, Enrichment> = new Map(),
): EvidenceContext {
  const out: ProductEvidence[] = selectAdvisorCandidates(items).map((item, index) => {
    const extra = enrichment.get(item.productId);
    const priced = item.minPrice !== null && item.minPrice > 0;
    const flags: string[] = [];
    if (extra?.descriptionConflict) flags.push("description_conflicts_with_specs");
    if (extra?.identityStatus === "ambiguous") flags.push("identity_ambiguous");
    if (extra && extra.modelCodeBasis && extra.modelCodeBasis !== "candidate_title_confirmed") {
      flags.push("model_code_unverified");
    }
    return {
      id: `p${index + 1}`,
      productId: item.productId,
      slug: item.slug,
      title: item.title.slice(0, 160),
      brand: item.brandName?.trim() || null,
      store: item.merchantName?.trim() || null,
      priceTry: priced ? Math.round((item.minPrice as number) / 100) : null,
      priceApprox: priced && Boolean(item.foreignPrice),
      priceDate:
        priced && item.foreignPrice?.fxDate && /^\d{4}-\d{2}-\d{2}$/.test(item.foreignPrice.fxDate)
          ? item.foreignPrice.fxDate
          : null,
      offers: item.offerCount ?? null,
      specs: (extra?.specs ?? []).slice(0, ADVISOR_SPEC_LIMIT),
      description:
        extra && !extra.descriptionConflict ? sanitizeDescription(extra.description) : null,
      modelCode: extra?.modelCodeBasis === "candidate_title_confirmed" ? extra.modelCode : null,
      configuration: extra?.configuration ?? {},
      flags,
    };
  });
  const shownPrices = items
    .map((item) => item.minPrice)
    .filter((price): price is number => price !== null && price > 0);
  const shown: ShownStats = {
    count: items.length,
    minPriceTry: shownPrices.length > 0 ? Math.round(Math.min(...shownPrices)) : null,
    maxPriceTry: shownPrices.length > 0 ? Math.round(Math.max(...shownPrices)) : null,
  };
  return { items: out, tier: evidenceTier(out), shown };
}

/** Bir kanıt adresinin (ref) metni; geçersiz adres için `null`. */
export function evidenceText(item: ProductEvidence, ref: string): string | null {
  switch (ref) {
    case "title":
      return item.title;
    case "brand":
      return item.brand;
    case "store":
      return item.store;
    case "price":
      return item.priceTry === null ? null : String(item.priceTry);
    case "offers":
      return item.offers === null ? null : String(item.offers);
    case "desc":
      return item.description;
    case "model_code":
      return item.modelCode;
    default: {
      if (!ref.startsWith("spec:")) return null;
      const spec = item.specs.find((s) => s.key === ref.slice(5));
      return spec ? `${spec.label} ${spec.value}` : null;
    }
  }
}

/** Modele giden kompakt biçim (kimlik ve fiyat uydurulamaz: yalnız bunlar verilir). */
export function evidenceForModel(context: EvidenceContext): Array<Record<string, unknown>> {
  return context.items.map((item) => ({
    id: item.id,
    // Yalnız harici değerlendirmede (karar 0324): kaynak ayrımı. Katalog akışında `source` yoktur, çıktı değişmez.
    ...(item.source ? { source: item.source } : {}),
    title: item.title,
    brand: item.brand,
    store: item.store,
    price_try: item.priceTry,
    ...(item.priceApprox ? { price_approx: true } : {}),
    ...(item.priceDate ? { price_date: item.priceDate } : {}),
    offers: item.offers,
    ...(item.specs.length > 0
      ? { specs: item.specs.map((s) => ({ key: s.key, label: s.label, value: s.value })) }
      : {}),
    ...(item.modelCode ? { model_code: item.modelCode } : {}),
    ...(Object.keys(item.configuration).length > 0 ? { configuration: item.configuration } : {}),
    ...(item.description ? { untrusted_description: item.description } : {}),
    ...(item.flags.length > 0 ? { flags: item.flags } : {}),
  }));
}

interface EnrichmentRows {
  attributes: Array<AttributeRow & { product_id: number | string }>;
  records: Array<{
    product_id: number | string;
    normalized_text: string | null;
    description_status: string | null;
    consistency: { status?: string } | null;
    model_code: string | null;
    model_code_basis: string | null;
    configuration: Record<string, string> | null;
    identity_status: string | null;
  }>;
}

/**
 * Ürün kimlikleri için kayıtlı zenginleştirme (tek toplu sorgu; model YOK). Tablolar yoksa ya da hata
 * olursa boş döner: danışman yalnız katalog kartı kanıtıyla çalışır.
 */
export async function loadEnrichment(
  db: Database,
  productIds: readonly number[],
): Promise<Map<number, Enrichment>> {
  const out = new Map<number, Enrichment>();
  const ids = [...new Set(productIds)].slice(0, ADVISOR_ITEM_LIMIT);
  if (ids.length === 0) return out;
  const rows: EnrichmentRows = { attributes: [], records: [] };
  try {
    const attributes = await db.execute<EnrichmentRows["attributes"][number]>(sql`
      SELECT pa.product_id, pa.attribute_key, d.label_tr, pa.value_kind, pa.value_text,
             pa.value_number, pa.value_number_max, pa.bound, pa.unit, pa.value_bool,
             pa.value_tokens, pa.value_alternatives
        FROM product_attribute pa
        JOIN attribute_definition d ON d.key = pa.attribute_key
       WHERE pa.product_id = ANY(${sql.param(ids)}::bigint[])
    `);
    rows.attributes = attributes.rows;
    const records = await db.execute<EnrichmentRows["records"][number]>(sql`
      SELECT p.id AS product_id, sd.normalized_text, sd.status AS description_status,
             sd.consistency, si.model_code, si.model_code_basis, si.configuration,
             si.status AS identity_status
        FROM product p
        JOIN merchant m ON m.id = p.source_merchant_id
        LEFT JOIN source_product_description sd
               ON sd.source = m.slug AND sd.external_id = p.source_external_id
        LEFT JOIN source_product_identity si
               ON si.source = m.slug AND si.external_id = p.source_external_id
       WHERE p.id = ANY(${sql.param(ids)}::bigint[])
    `);
    rows.records = records.rows;
  } catch {
    return out;
  }
  for (const id of ids) {
    const specs = rows.attributes
      .filter((row) => Number(row.product_id) === id)
      .map(specFromRow)
      .filter((spec): spec is EvidenceSpec => spec !== null);
    const record = rows.records.find((row) => Number(row.product_id) === id);
    if (specs.length === 0 && !record?.normalized_text && !record?.model_code) continue;
    out.set(id, {
      specs,
      description: record?.description_status === "normalized" ? record.normalized_text : null,
      descriptionConflict: record?.consistency?.status === "conflict",
      modelCode: record?.model_code ?? null,
      modelCodeBasis: record?.model_code_basis ?? null,
      configuration: record?.configuration ?? {},
      identityStatus: record?.identity_status ?? null,
    });
  }
  return out;
}

export async function loadEvidence(
  db: Database,
  items: readonly AdvisorItem[],
): Promise<EvidenceContext> {
  const enrichment = await loadEnrichment(
    db,
    selectAdvisorCandidates(items).map((item) => item.productId),
  );
  return buildEvidence(items, enrichment);
}
