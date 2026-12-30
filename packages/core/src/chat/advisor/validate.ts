/**
 * Danışman çıktısı sözleşmesi ve kanıt-iddia doğrulayıcı (karar 0302). SAF: DB/ağ/model yok.
 *
 * 0203 doğrulayıcısı danışmanlık dilini yasak kelimelerle engelliyordu (kalite, performans, ideal, "daha X"):
 * cevaplar bu yüzden mekanikti. Burada ilke tersine çevrilir: dil serbesttir ama her ÜRÜNE ÖZGÜ iddia bir
 * kanıt adresine (`ref`) bağlanmak zorundadır ve sunucu alıntıyı kanıt metniyle karşılaştırır:
 *
 * - ürün kimliği ve fiyat modelden gelmez: `item` yalnız bağlamdaki `p1..pN` olabilir; fiyat sunucudan eklenir;
 * - rakamlı her sözcük o iddianın alıntılarında bulunmalıdır;
 * - risk sözcükleri (FPS, pil ömrü, kalıcılık, dayanıklılık, soğutma, garanti, stok, kargo ...) yalnız
 *   alıntının kendisinde geçiyorsa kullanılabilir (kanıtsız performans iddiası reddedilir);
 * - üstünlük etiketleri ("bütçe dostu", "daha büyük kapasiteli") aday kümeye karşı HESAPLANIR; hesap tutmazsa
 *   etiket nötrleştirilir (ürün ve gerekçesi kalır);
 * - genel tavsiye (`advice`) ürün adı, marka ya da rakam içeremez; özet yalnız küme olgularını söyleyebilir.
 * Geçmeyen parça atılır; hiçbir şey geçmezse değerlendirme gösterilmez.
 */

import { cleanText } from "../contract.ts";
import { dropRepeatedGuidance, parseGuidance, validateGuidance } from "../guidance/guidance.ts";
import {
  assembledFact,
  buildClaims,
  type ClaimHelpers,
  composeReason,
  hasAnchoredClaim,
} from "./claims.ts";
import {
  type AdvisorClaimView,
  CLAIM_KINDS,
  CLAIM_TEXT_MAX,
  CLAIMS_PER_PICK,
  COMPUTE_OPS,
} from "./claims-contract.ts";
import {
  type EvidenceContext,
  type EvidenceTier,
  evidenceText,
  type ProductEvidence,
} from "./evidence.ts";

export const ADVISOR_LABEL_MAX = 28;
export const ADVISOR_REASON_MAX = 300;
export const ADVISOR_CAVEAT_MAX = 200;
export const ADVISOR_NOTE_MAX = 360;
export const ADVISOR_SUMMARY_MAX = 420;
export const ADVISOR_ADVICE_MAX = 380;
export const ADVISOR_FOLLOW_UP_MAX = 64;
const QUOTE_MAX = 120;

export const NEUTRAL_LABELS = ["Öne çıkan seçim", "Alternatif seçenek"] as const;

export interface AdvisorEvidenceRef {
  item?: string;
  ref: string;
  quote: string;
}

/** Modelin ürettiği ham biçim (doğrulanmamış). */
export interface RawAdvisorOutput {
  summary?: unknown;
  picks?: unknown;
  notes?: unknown;
  advice?: unknown;
  follow_ups?: unknown;
}

export interface AdvisorPickView {
  item: string;
  /** Katalog ürün kimliği; harici (canlı internet) ürünlerde `null` (sahte kimlik yok). */
  productId: number | null;
  /** Yalnız harici ürün: `lr_…` referansı. */
  liveRef?: string | null;
  source?: "catalog" | "live_web";
  slug: string;
  title: string;
  brand: string | null;
  store: string | null;
  priceTry: number | null;
  priceApprox: boolean;
  label: string;
  reason: string;
  caveat: string | null;
  refs: string[];
  /** Tür etiketli doğrulanmış iddialar (karar 0307); eski kayıtlarda yoktur, `reason` metni geçerlidir. */
  claims?: AdvisorClaimView[];
}

/** Kullanıcıya giden, doğrulanmış değerlendirme. */
export interface AdvisorView {
  summary: string | null;
  picks: AdvisorPickView[];
  notes: string[];
  advice: string | null;
  followUps: string[];
  /** Karar 0308 ek 2: dogrulanmis GENEL rehber parcalari (eski satirlarda yok). */
  guidance?: string[];
  tier: EvidenceTier;
  /** Değerlendirmenin dayandığı aday ürün sayısı (üstünlük iddiaları bu kümeyle sınırlıdır). */
  scope: number;
}

export interface AdvisorVerdict {
  view: AdvisorView | null;
  rejected: string[];
}

// ---------------------------------------------------------------------------
// Metin yardımcıları
// ---------------------------------------------------------------------------

function fold(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .replace(/\s+/g, " ")
    .trim();
}

function numbersIn(text: string): string[] {
  return (text.match(/\d[\d.,]*/g) ?? []).map((t) => t.replace(/[^\d]/g, "")).filter(Boolean);
}

/** Arayüz kuralları: yasak sözcükler ve TÜMÜ BÜYÜK HARF. */
const UI_BANNED_RE =
  /(?<![\p{L}\d])(?:sat[ıi]n al\p{L}*|dupe|ucuz\p{L}*|m[uü]kemmel\p{L}*|kesinlikle|tavsiye ederim)(?![\p{L}\d])/iu;

function allCaps(text: string): boolean {
  const letters = [...text].filter((c) => /\p{L}/u.test(c));
  return letters.length >= 12 && letters.every((c) => c === c.toLocaleUpperCase("tr-TR"));
}

/**
 * Kanıtsız kalmaması gereken risk sözcükleri: ürüne ÖZGÜ performans/dayanıklılık/yetenek, stok, teslimat
 * ve garanti iddiaları. Yalnız iddianın alıntılarında (yani kanıtın kendisinde) geçiyorsa serbesttir.
 */
const RISK_TERMS: ReadonlyArray<readonly [string, RegExp]> = [
  ["fps", /\bfps\b|kare hizi|kare\/sn/],
  ["tgp", /\btgp\b/],
  ["battery_life", /pil omr\w*|sarj suresi|batarya omr\w*|saat(?:e kadar)? kullan\w*/],
  ["longevity", /kalici\w*|uzun sure(?:li)?\b|gun boyu|saat boyunca/],
  ["durability", /dayanikl\w*|saglam\w*|darbe\w*|su gecirmez|suya dayanik\w*/],
  ["cooling", /sogutma\w*|isinma\w*|sicaklik\w*/],
  ["quality", /(?:ses|goruntu|baski|kamera|ekran) kalite\w*|kaliteli/],
  ["performance", /performans\w*|guclu\b|hizli\b|akici\w*|yuksek hiz\w*/],
  ["silence", /sessiz\w*|gurultu\w*/],
  ["weight", /\bhafif\w*|\bagir\b|tasimasi kolay/],
  ["warranty", /garanti\w*/],
  ["stock", /stok\w*|mevcut\b|tukenmek\w*/],
  ["delivery", /kargo\w*|teslimat\w*|ayni gun|hizli gonderi\w*/],
  ["freshness", /guncel\b|bugun|su an/],
  ["authentic", /orijinal\w*|sertifikal\w*|resmi distribut\w*/],
  ["compat", /uyumlu\w*|uyar\b/],
  ["material", /pamuk\w*|polyester\w*|deri\b|suni deri|celik\b|ahsap\w*|plastik\w*|kumas\w*/],
  [
    "scope_superlative",
    /\ben (?:uygun|ucuz|ekonomik|yuksek|dusuk|pahali|iyi|guclu|buyuk|kucuk|hafif|ince)\b|\btek (?:aday|urun|secenek|model)\w*|\blistedeki en\b|\badaylar arasinda\b|\bsadece bu\b|\byalniz(?:ca)? bu\b/,
  ],
  ["longlasting_scent", /koku\w* (?:kalic|uzun)\w*|kalicilik\w*/],
];

function riskTerms(text: string): string[] {
  const folded = fold(text);
  return RISK_TERMS.filter(([, re]) => re.test(folded)).map(([name]) => name);
}

/** Kullanıcının kendi sorgusundaki sözcükler (ör. "oyun performansı") bağlam olarak serbesttir. */
function queryRisks(query: string): ReadonlySet<string> {
  return new Set(riskTerms(query));
}

/** İddianın alıntıları (kanıt metinleri) birleşimi. */
function quotedText(refs: readonly AdvisorEvidenceRef[]): string {
  return refs.map((r) => r.quote).join(" ");
}

// ---------------------------------------------------------------------------
// Kanıt doğrulama
// ---------------------------------------------------------------------------

/** Model `p1`, `P1`, `1`, `ürün 1` gibi yazabilir; yalnız rakamı bağlamdaki kimliğe eşler (kimlik yine sunucudan). */
function normalizeId(id: unknown): string | null {
  if (typeof id !== "string") return null;
  const digits = id.match(/^\D{0,8}(\d{1,2})\D{0,2}$/);
  return digits ? `p${Number(digits[1])}` : null;
}

function findItem(context: EvidenceContext, id: unknown): ProductEvidence | null {
  const wanted = normalizeId(id);
  if (wanted) return context.items.find((item) => item.id === wanted) ?? null;
  // Şema enum'u modeli kimliğe zorlar; yine de ürün başlığı yazılırsa TAM eşleşen başlık kabul edilir.
  if (typeof id !== "string") return null;
  const folded = fold(id);
  const exact = context.items.filter((item) => fold(item.title) === folded);
  return exact.length === 1 ? (exact[0] ?? null) : null;
}

/** Doğrulama için: iç kimlikler rakamsız bir sözcükle değiştirilir (başlıktaki rakamlar iddia sayılmaz). */
function maskIds(text: string): string {
  return text.replace(/\bp(\d{1,2})\b/gi, "ürün");
}

/** Sınırı aşan etiket sözcüğün ortasından kesilmez. */
function wholeWords(value: unknown, max: number): string {
  const full = cleanText(value, max * 3) ?? "";
  if (full.length <= max) return full;
  const cut = full.slice(0, max + 1);
  return cut.slice(0, Math.max(0, cut.lastIndexOf(" "))).replace(/[\s,:;-]+(?:için|ve|ile)?$/u, "");
}

/** Metinde anılan iç kimlik (`p3`) kullanıcıya gösterilmez: ürünün kısa adıyla değiştirilir. */
export function humanizeIds(text: string, context: EvidenceContext): string {
  return text.replace(
    /(?:(?<![\p{L}\p{N}])([\p{L}\p{N}]+) )?\bp(\d{1,2})\b/giu,
    (match, before: string | undefined, n: string) => {
      const item = context.items.find((candidate) => candidate.id === `p${Number(n)}`);
      if (!item) return match;
      const words = item.title.split(/\s+/).slice(0, 4).join(" ");
      const name = words.length > 40 ? `${words.slice(0, 40).trimEnd()}…` : words;
      // "Ugreen p2" -> ürün adı zaten markayla başlıyorsa marka yinelenmez.
      if (before === undefined) return name;
      return fold(before) === fold(name.split(" ")[0] ?? "") ? name : `${before} ${name}`;
    },
  );
}

/** Alıntı, kanıt metninde BİREBİR (katlanmış) geçmelidir; fiyat/teklifte yalnız rakamlar. */
function quoteMatches(ref: string, source: string, quote: string): boolean {
  if (ref === "price" || ref === "offers")
    return numbersIn(quote).join("") === numbersIn(source).join("");
  const q = fold(quote);
  if (q.length === 0) return false;
  if (fold(source).includes(q)) return true;
  // Boşluk/noktalama farkı ("RTX5050" ~ "RTX 5050") aynı alıntıdır; en az 4 karakter gerekir.
  const compact = (text: string) => fold(text).replace(/[^a-z0-9]+/g, "");
  const cq = compact(quote);
  return cq.length >= 4 && compact(source).includes(cq);
}

function parseEvidence(
  value: unknown,
  context: EvidenceContext,
  defaultItem: string | null,
): { refs: AdvisorEvidenceRef[]; problems: string[] } {
  const refs: AdvisorEvidenceRef[] = [];
  const problems: string[] = [];
  if (!Array.isArray(value)) return { refs, problems: ["evidence_missing"] };
  for (const raw of value.slice(0, 6)) {
    if (typeof raw !== "object" || raw === null) {
      problems.push("evidence_shape");
      continue;
    }
    const entry = raw as Record<string, unknown>;
    const itemId = typeof entry.item === "string" ? entry.item : defaultItem;
    const item = findItem(context, itemId);
    const ref = typeof entry.ref === "string" ? entry.ref.slice(0, 48) : "";
    const quote = cleanText(entry.quote, QUOTE_MAX);
    if (!item || !quote) {
      problems.push("evidence_item_unknown");
      continue;
    }
    const source = evidenceText(item, ref);
    if (source === null) {
      problems.push("evidence_ref_unknown");
      continue;
    }
    if (!quoteMatches(ref, source, quote)) {
      problems.push("evidence_quote_mismatch");
      continue;
    }
    refs.push({ item: item.id, ref, quote });
  }
  return { refs, problems };
}

const COMPARATIVE_RE =
  /(?<![\p{L}\d])(?:k[ıi]yasla\p{L}*|g[öo]re|di[ğg]er\p{L}*|aksine|oranla\p{L}*|fark\p{L}*|yerine)(?![\p{L}\d])/iu;

/** Kanıt gerektirmeyen metin denetimi: yasak sözcük, büyük harf, iç kimlik, bağlantı/işaretleme. */
function basicProblem(text: string): string | null {
  if (UI_BANNED_RE.test(text)) return "banned_word";
  if (allCaps(text)) return "all_caps";
  if (/\bp\d{1,2}\b/i.test(text)) return "internal_id_in_text";
  if (/https?:\/\/|<[a-z]/i.test(text)) return "markup_or_link";
  return null;
}

/** Ürüne özgü bir cümle için ortak denetim; sorun varsa kısa kod, yoksa `null`. */
function claimProblem(
  text: string,
  refs: readonly AdvisorEvidenceRef[],
  extraNumbers: readonly string[] = [],
  comparativeNumbers: readonly string[] = [],
): string | null {
  const basic = basicProblem(text);
  if (basic) return basic;
  if (refs.length === 0) return "no_evidence";
  const quoted = quotedText(refs);
  // Karşılaştırma cümlesi ("diğer 1TB modellere göre") başka adayın başlık/özellik rakamına değinebilir.
  const comparative = COMPARATIVE_RE.test(text) ? comparativeNumbers : [];
  const allowed = new Set([...numbersIn(quoted), ...extraNumbers, ...comparative]);
  for (const number of numbersIn(text)) {
    if (!allowed.has(number)) return "number_without_evidence";
  }
  const quotedRisks = new Set(riskTerms(quoted));
  for (const risk of riskTerms(text)) {
    if (!quotedRisks.has(risk)) return `unsupported_claim:${risk}`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Üstünlük etiketleri: aday kümeye karşı hesap
// ---------------------------------------------------------------------------

const PERFORMANCE_KEYS = new Set([
  "ram_gb",
  "storage_gb",
  "cpu_cores",
  "cpu_base_ghz",
  "cpu_max_ghz",
  "gpu_memory_gb",
  "refresh_rate_hz",
  "power_w",
  "battery_mah",
]);
const SIZE_KEYS = new Set(["capacity_l", "storage_gb", "ram_gb", "battery_mah", "volume_ml"]);
const COMPACT_KEYS = new Set([
  "weight_kg",
  "screen_size_inch",
  "width_cm",
  "height_cm",
  "depth_cm",
]);

function pricedMedian(items: readonly ProductEvidence[]): number | null {
  const prices = items
    .map((item) => item.priceTry)
    .filter((p): p is number => p !== null)
    .sort((a, b) => a - b);
  if (prices.length < 2) return null;
  const mid = Math.floor(prices.length / 2);
  return prices.length % 2 === 1
    ? (prices[mid] as number)
    : ((prices[mid - 1] as number) + (prices[mid] as number)) / 2;
}

/** `item` bu özellikte, değeri karşılaştırılabilir ≥2 ürün arasında uç değere (max/min) sahip mi? */
function specExtreme(
  item: ProductEvidence,
  context: EvidenceContext,
  keys: ReadonlySet<string>,
  cited: readonly string[],
  direction: "max" | "min",
): boolean {
  for (const key of keys) {
    if (!cited.includes(`spec:${key}`)) continue;
    const mine = item.specs.find((s) => s.key === key)?.comparable ?? null;
    if (mine === null) continue;
    const others = context.items
      .filter((other) => other.id !== item.id)
      .map((other) => other.specs.find((s) => s.key === key)?.comparable ?? null)
      .filter((v): v is number => v !== null);
    if (others.length === 0) continue;
    const best = direction === "max" ? Math.max(...others) : Math.min(...others);
    if (direction === "max" ? mine >= best : mine <= best) return true;
  }
  return false;
}

/** Etiket iddia taşıyorsa (karşılaştırma/üstünlük) hesabı tutmalı; tutmazsa `false`. */
export function labelSupported(
  label: string,
  item: ProductEvidence,
  context: EvidenceContext,
  citedRefs: readonly string[],
): boolean {
  const low = fold(label);
  const prices = context.items.map((i) => i.priceTry).filter((p): p is number => p !== null);
  const median = pricedMedian(context.items);
  const priceCue = /butce|uygun fiyat|ekonomik|en dusuk|en uygun|ucuz|fiyat avantaj/.test(low);
  const perfCue = /performans|guclu|hizli/.test(low);
  const sizeCue = /kapasite|buyuk|genis|yuksek hacim/.test(low);
  const compactCue = /hafif|kompakt|kucuk|tasinabilir/.test(low);
  const superlative = /\ben\b/.test(low);
  if (priceCue || /fiyat\/performans|fiyat performans/.test(low)) {
    if (item.priceTry === null || median === null) return false;
    if (item.priceTry > median) return false;
    if (superlative && item.priceTry !== Math.min(...prices)) return false;
    if (/fiyat\/performans|fiyat performans/.test(low)) {
      return specExtreme(item, context, PERFORMANCE_KEYS, citedRefs, "max");
    }
  }
  if (perfCue && !specExtreme(item, context, PERFORMANCE_KEYS, citedRefs, "max")) return false;
  if (sizeCue && !specExtreme(item, context, SIZE_KEYS, citedRefs, "max")) return false;
  if (compactCue && !specExtreme(item, context, COMPACT_KEYS, citedRefs, "min")) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Ana doğrulayıcı
// ---------------------------------------------------------------------------

function cleanFollowUps(value: unknown, rejected: string[]): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const raw of value.slice(0, 5)) {
    const text = cleanText(raw, ADVISOR_FOLLOW_UP_MAX);
    if (!text || text.length < 8) continue;
    if (UI_BANNED_RE.test(text) || /\bp\d{1,2}\b/i.test(text) || /\d{3,}/.test(text)) {
      rejected.push("follow_up_invalid");
      continue;
    }
    if (out.some((existing) => fold(existing) === fold(text))) continue;
    out.push(text);
    if (out.length === 3) break;
  }
  return out;
}

const claimHelpers: ClaimHelpers = {
  fold,
  numbersIn,
  riskTerms,
  basicProblem,
  claimProblem,
  maskIds,
  humanizeIds,
  parseEvidence,
};

export function validateAdvisor(
  raw: unknown,
  context: EvidenceContext,
  options: { maxPicks: number; query?: string; earlierGuidance?: readonly string[] },
): AdvisorVerdict {
  const fromQuery = queryRisks(options.query ?? "");
  const rejected: string[] = [];
  if (typeof raw !== "object" || raw === null) return { view: null, rejected: ["not_object"] };
  const input = raw as RawAdvisorOutput;
  const priced = context.items.filter((item) => item.priceTry !== null).length;
  // Sunucunun doğrulayabildiği aritmetik: iki aday ürünün fiyat FARKI (TL) iddia sayılmaz.
  const prices = context.items.map((item) => item.priceTry).filter((p): p is number => p !== null);
  const priceDiffs: string[] = [];
  for (const a of prices) for (const b of prices) if (a > b) priceDiffs.push(String(a - b));
  // Aynı birimli başlık/özellik değerlerinin FARKI ("64GB" ile "16GB" -> "48 GB daha fazla bellek") sunucunun
  // doğrulayabildiği aritmetiktir; farkın kendisi alıntı gerektirmez.
  const unitValues = new Map<string, number[]>();
  for (const item of context.items) {
    const texts = [item.title, ...item.specs.map((spec) => spec.value)];
    for (const text of texts) {
      for (const m of text.matchAll(
        /(\d+(?:[.,]\d+)?)\s*(gb|tb|mb|hz|inç|inc|kg|mah|mp|w|cm|mm|ml)(?![\p{L}])/giu,
      )) {
        const unit = (m[2] as string).toLowerCase();
        const values = unitValues.get(unit) ?? [];
        values.push(Number((m[1] as string).replace(",", ".")));
        unitValues.set(unit, values);
      }
    }
  }
  const unitDiffs: string[] = [];
  for (const values of unitValues.values()) {
    for (const a of values) {
      for (const b of values) {
        if (a > b) unitDiffs.push(String(Math.round((a - b) * 100) / 100));
      }
    }
  }
  // Başka bir adayın TAM fiyatı ve (yalnız karşılaştırma cümlesinde) başlık/özellik rakamları.
  const otherPrices = prices.map(String);
  const titleNumbers = context.items.flatMap((item) => [
    ...numbersIn(item.title),
    ...item.specs.flatMap((s) => numbersIn(s.value)),
  ]);
  // Birim farkları yalnız karşılaştırma cümlesinde serbesttir ("ek 48 GB bellek").
  titleNumbers.push(...unitDiffs);
  const allNumbers = new Set(
    context.items.flatMap((item) => [
      ...numbersIn(item.title),
      ...(item.priceTry === null ? [] : [String(item.priceTry)]),
      ...item.specs.flatMap((s) => numbersIn(s.value)),
    ]),
  );
  // Küme olguları: ürün sayısı, fiyatlı ürün sayısı, en düşük/yüksek fiyat ve bunların 1.000 TL'ye
  // yuvarlanmış (aşağı/yukarı/yakın) biçimleri ("yaklaşık 10.000 ile 25.000 TL arasında").
  const shownExtremes = [context.shown?.minPriceTry, context.shown?.maxPriceTry].filter(
    (price): price is number => typeof price === "number",
  );
  const extremes = [
    ...(prices.length > 0 ? [Math.min(...prices), Math.max(...prices)] : []),
    ...shownExtremes,
  ];
  const setNumbers = [
    String(context.items.length),
    String(priced),
    ...(context.shown ? [String(context.shown.count)] : []),
    ...extremes.flatMap((p) => [
      String(Math.round(p)),
      String(Math.floor(p / 1000) * 1000),
      String(Math.ceil(p / 1000) * 1000),
      String(Math.round(p / 1000) * 1000),
    ]),
  ];

  // --- Öne çıkanlar ---
  const picks: AdvisorPickView[] = [];
  const seen = new Set<string>();
  if (Array.isArray(input.picks)) {
    for (const rawPick of input.picks.slice(0, options.maxPicks + 2)) {
      if (picks.length >= options.maxPicks) break;
      if (typeof rawPick !== "object" || rawPick === null) continue;
      const entry = rawPick as Record<string, unknown>;
      const item = findItem(context, entry.item);
      if (!item || seen.has(item.id)) {
        rejected.push(item ? "pick_duplicate" : "pick_item_unknown");
        continue;
      }
      const { refs, problems } = parseEvidence(entry.evidence, context, item.id);
      const own = refs.filter((r) => r.item === item.id);
      // Karar 0307: tür etiketli iddialar. Her iddia ayrı doğrulanır; geçersiz biri yalnız kendini düşürür.
      let claimsView: AdvisorClaimView[] | undefined;
      let reasonRaw: string | null;
      let reason: string | null;
      let claimRefs: string[] = [];
      if (Array.isArray(entry.claims)) {
        const built = buildClaims(entry.claims, item, {
          context,
          query: options.query ?? "",
          extraNumbers: [...priceDiffs, ...otherPrices],
          comparativeNumbers: titleNumbers,
          helpers: claimHelpers,
        });
        rejected.push(...built.rejected);
        let claims = built.claims;
        if (!hasAnchoredClaim(claims)) {
          // Doğrulanmış karar kanıtı varsa seçim kaybolmaz: olgu o alıntıdan sunucuda kurulur.
          const fallback = assembledFact(own, item, fold);
          if (fallback) claims = [fallback, ...claims];
        }
        if (!hasAnchoredClaim(claims)) {
          rejected.push(problems[0] ?? "pick_no_anchored_claim");
          continue;
        }
        claimsView = claims;
        claimRefs = claims.flatMap((claim) => claim.refs);
        reasonRaw = composeReason(claims);
        reason = reasonRaw;
      } else {
        reasonRaw = cleanText(entry.reason, ADVISOR_REASON_MAX);
        reason = reasonRaw ? maskIds(reasonRaw) : null;
        if (!reason || own.length === 0) {
          rejected.push(problems[0] ?? "pick_reason_missing");
          continue;
        }
        const problem = claimProblem(reason, own, [...priceDiffs, ...otherPrices], titleNumbers);
        if (problem) {
          rejected.push(`pick:${problem}`);
          continue;
        }
      }
      let caveat = cleanText(entry.caveat, ADVISOR_CAVEAT_MAX);
      if (caveat && claimProblem(caveat, own.length > 0 ? own : refs)) caveat = null;
      let label = wholeWords(entry.label, ADVISOR_LABEL_MAX);
      const citedRefs = [...own.map((r) => r.ref), ...claimRefs];
      if (
        !label ||
        UI_BANNED_RE.test(label) ||
        /\d/.test(label) ||
        !labelSupported(label, item, context, citedRefs)
      ) {
        if (label) rejected.push("label_neutralized");
        label = NEUTRAL_LABELS[picks.length === 0 ? 0 : 1];
      }
      seen.add(item.id);
      picks.push({
        item: item.id,
        productId: item.productId,
        ...(item.source === "live_web"
          ? { source: "live_web" as const, liveRef: item.liveRef ?? null }
          : {}),
        slug: item.slug,
        title: item.title,
        brand: item.brand,
        store: item.store,
        priceTry: item.priceTry,
        priceApprox: item.priceApprox,
        label,
        reason: claimsView
          ? (reasonRaw as string)
          : reasonRaw
            ? humanizeIds(reasonRaw, context)
            : (reason as string),
        caveat,
        refs: [...new Set(citedRefs)],
        ...(claimsView ? { claims: claimsView } : {}),
      });
    }
  }

  // --- Notlar (karşılaştırma / fark / fiyat değerlendirmesi) ---
  const notes: string[] = [];
  if (Array.isArray(input.notes)) {
    for (const rawNote of input.notes.slice(0, 4)) {
      if (notes.length >= 3) break;
      if (typeof rawNote !== "object" || rawNote === null) continue;
      const entry = rawNote as Record<string, unknown>;
      const textRaw = cleanText(entry.text, ADVISOR_NOTE_MAX);
      const text = textRaw ? maskIds(textRaw) : null;
      const { refs } = parseEvidence(entry.evidence, context, null);
      if (!text) continue;
      const problem = claimProblem(text, refs, [...priceDiffs, ...otherPrices], titleNumbers);
      if (problem) {
        rejected.push(`note:${problem}`);
        continue;
      }
      notes.push(textRaw ? humanizeIds(textRaw, context) : text);
    }
  }

  // --- Özet: yalnız küme olguları ---
  const summaryRaw = cleanText(input.summary, ADVISOR_SUMMARY_MAX);
  let summary = summaryRaw ? maskIds(summaryRaw) : null;
  if (summary) {
    const bad = UI_BANNED_RE.test(summary)
      ? "banned"
      : allCaps(summary)
        ? "caps"
        : /\bp\d{1,2}\b/i.test(summary)
          ? "id"
          : riskTerms(summary).find((risk) => !fromQuery.has(risk))
            ? `risk:${riskTerms(summary).find((risk) => !fromQuery.has(risk))}`
            : numbersIn(summary).some((n) => !allNumbers.has(n) && !setNumbers.includes(n))
              ? "number"
              : null;
    if (bad) {
      rejected.push(`summary_invalid:${bad}`);
      summary = null;
    } else if (summaryRaw) {
      summary = humanizeIds(summaryRaw, context);
    }
  }

  // --- Satın alma tavsiyesi (karar 0307): ürünlere yalnız p-kimliğiyle değinilir (sunucu adla değiştirir);
  // rakam yalnız kullanıcının sorgusundaki rakamlar; risk sözcüğü yalnız kullanıcının sorgusunda geçiyorsa. ---
  let advice = cleanText(input.advice, ADVISOR_ADVICE_MAX);
  if (advice) {
    const masked = maskIds(advice);
    const folded = fold(masked);
    const names = context.items.flatMap((item) => [item.brand, item.modelCode]).filter(Boolean);
    const named = names.find(
      (name) => name && fold(name).length >= 3 && folded.includes(fold(name)),
    );
    const queryNumbers = new Set(numbersIn(options.query ?? ""));
    const bad = UI_BANNED_RE.test(masked)
      ? "banned"
      : allCaps(masked)
        ? "caps"
        : numbersIn(masked).some((n) => !queryNumbers.has(n))
          ? "digit"
          : named
            ? "product_name"
            : riskTerms(masked).find((risk) => !fromQuery.has(risk))
              ? "risk"
              : /https?:\/\/|<[a-z]/i.test(masked)
                ? "markup"
                : null;
    if (bad) {
      rejected.push(`advice_invalid:${bad}`);
      advice = null;
    } else {
      advice = humanizeIds(advice, context);
    }
  }

  const followUps = cleanFollowUps(input.follow_ups, rejected);
  // Karar 0308 ek 2: genel rehber ürün kanıtına dayanmaz; yapısal şeritten geçer, önceki rehberi tekrarlamaz.
  const guidanceChecked = validateGuidance(parseGuidance(raw), {
    shownTitles: context.items.map((item) => item.title),
    ...(options.query ? { query: options.query } : {}),
    brands: context.items.map((item) => item.brand).filter((brand): brand is string => !!brand),
  });
  rejected.push(...guidanceChecked.rejected.map((reason) => `guidance:${reason}`));
  const guidance = dropRepeatedGuidance(guidanceChecked.segments, options.earlierGuidance ?? []);
  if (picks.length === 0 && notes.length === 0 && !summary && !advice && guidance.length === 0) {
    return { view: null, rejected };
  }
  return {
    view: {
      summary,
      picks,
      notes,
      advice,
      followUps,
      ...(guidance.length > 0 ? { guidance } : {}),
      tier: context.tier,
      scope: context.items.length,
    },
    rejected,
  };
}

// ---------------------------------------------------------------------------
// Model şeması
// ---------------------------------------------------------------------------

/** Bağlamda gerçekten bulunan kanıt adresleri: model başka bir ref uyduramaz (şema enum'u). */
export function availableRefs(context: EvidenceContext): string[] {
  const refs = new Set<string>(["title", "price", "brand", "store", "offers"]);
  for (const item of context.items) {
    for (const spec of item.specs) refs.add(`spec:${spec.key}`);
    if (item.description) refs.add("desc");
    if (item.modelCode) refs.add("model_code");
  }
  return [...refs];
}

export function advisorSchema(maxPicks: number, context: EvidenceContext): Record<string, unknown> {
  const ids = context.items.map((item) => item.id);
  const refs = availableRefs(context);
  const evidence = (withItem: boolean) => ({
    type: "object",
    additionalProperties: false,
    required: withItem ? ["item", "ref", "quote"] : ["ref", "quote"],
    properties: {
      ...(withItem ? { item: { type: "string", enum: ids } } : {}),
      ref: { type: "string", enum: refs },
      quote: { type: "string", maxLength: QUOTE_MAX },
    },
  });
  return {
    type: "object",
    additionalProperties: false,
    required: ["summary", "picks", "notes", "advice", "follow_ups"],
    properties: {
      summary: { type: ["string", "null"], maxLength: ADVISOR_SUMMARY_MAX },
      picks: {
        type: "array",
        maxItems: maxPicks,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["item", "label", "reason", "caveat", "evidence"],
          properties: {
            item: { type: "string", enum: ids },
            label: { type: "string", maxLength: ADVISOR_LABEL_MAX },
            reason: { type: "string", maxLength: ADVISOR_REASON_MAX },
            caveat: { type: ["string", "null"], maxLength: ADVISOR_CAVEAT_MAX },
            evidence: { type: "array", minItems: 1, maxItems: 4, items: evidence(false) },
          },
        },
      },
      notes: {
        type: "array",
        maxItems: 3,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["text", "evidence"],
          properties: {
            text: { type: "string", maxLength: ADVISOR_NOTE_MAX },
            evidence: { type: "array", minItems: 1, maxItems: 5, items: evidence(true) },
          },
        },
      },
      advice: { type: ["string", "null"], maxLength: ADVISOR_ADVICE_MAX },
      follow_ups: {
        type: "array",
        maxItems: 3,
        items: { type: "string", maxLength: ADVISOR_FOLLOW_UP_MAX },
      },
    },
  };
}

/**
 * Karar 0307 şeması: her seçimde karar kanıtı (`evidence`) ve tür etiketli iddialar (`claims`). Hesaplanan iddiada
 * metin yazılmaz (`compute` + `vs`); çıkarım/tavsiyede gereksinim (`need`) sorgudan alıntılanır. İddia sayısı kanıt
 * düzeyine göre sınırlıdır; en küçük bir uzunluk yoktur.
 */
export function advisorClaimsSchema(
  maxPicks: number,
  context: EvidenceContext,
): Record<string, unknown> {
  const ids = context.items.map((item) => item.id);
  const refs = availableRefs(context);
  const evidence = (withItem: boolean, maxItems: number) => ({
    type: "array",
    maxItems,
    items: {
      type: "object",
      additionalProperties: false,
      required: withItem ? ["item", "ref", "quote"] : ["ref", "quote"],
      properties: {
        ...(withItem ? { item: { type: "string", enum: ids } } : {}),
        ref: { type: "string", enum: refs },
        quote: { type: "string", maxLength: QUOTE_MAX },
      },
    },
  });
  const claim = {
    type: "object",
    additionalProperties: false,
    required: ["kind", "text", "evidence", "need", "compute", "vs"],
    properties: {
      kind: { type: "string", enum: [...CLAIM_KINDS] },
      text: { type: ["string", "null"], maxLength: CLAIM_TEXT_MAX },
      evidence: evidence(false, 3),
      need: { type: ["string", "null"], maxLength: 80 },
      compute: { anyOf: [{ type: "string", enum: [...COMPUTE_OPS] }, { type: "null" }] },
      vs: { anyOf: [{ type: "string", enum: [...ids] }, { type: "null" }] },
    },
  };
  return {
    type: "object",
    additionalProperties: false,
    required: ["summary", "picks", "notes", "advice", "follow_ups"],
    properties: {
      summary: { type: ["string", "null"], maxLength: ADVISOR_SUMMARY_MAX },
      picks: {
        type: "array",
        maxItems: maxPicks,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["item", "label", "caveat", "evidence", "claims"],
          properties: {
            item: { type: "string", enum: ids },
            label: { type: "string", maxLength: ADVISOR_LABEL_MAX },
            caveat: { type: ["string", "null"], maxLength: ADVISOR_CAVEAT_MAX },
            evidence: { ...evidence(false, 4), minItems: 1 },
            claims: { type: "array", maxItems: CLAIMS_PER_PICK[context.tier], items: claim },
          },
        },
      },
      notes: {
        type: "array",
        maxItems: 3,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["text", "evidence"],
          properties: {
            text: { type: "string", maxLength: ADVISOR_NOTE_MAX },
            evidence: { ...evidence(true, 5), minItems: 1 },
          },
        },
      },
      advice: { type: ["string", "null"], maxLength: ADVISOR_ADVICE_MAX },
      follow_ups: {
        type: "array",
        maxItems: 3,
        items: { type: "string", maxLength: ADVISOR_FOLLOW_UP_MAX },
      },
    },
  };
}
