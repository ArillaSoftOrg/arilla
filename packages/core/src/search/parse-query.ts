/**
 * Kademe 2: sozluk tabanli ayristirma (docs/search.md). Saf fonksiyon - DB,
 * ag, model cagrisi yok. `lexiconEntries` disaridan enjekte edilir: testte
 * elle yazilir, uretimde `loadLexicon(db)`'den gelir.
 */

import { extractConversationalBudget } from "../clarification/price-language.ts";
import { findLexiconMatches, type LexiconEntry } from "./lexicon.ts";
import {
  normalizeQueryText,
  normalizeSizeToken,
  type Token,
  tokenizeWithOffsets,
} from "./normalize.ts";
import { extractPricePatterns } from "./price-patterns.ts";
import { searchSoftTermsEnabled, softTermMask, verbFillerMask } from "./soft-terms.ts";
import { buildTextSlots } from "./text-match.ts";
import type { QueryFilters, QueryObject } from "./types.ts";

export interface ParseQueryOptions {
  /**
   * Dusuk guven esigi: geneldeki tek/zayif bir esleme (orn. uzun, alakasiz
   * bir cumlede tek basina gecen bir kategori terimi) bu esigin altinda
   * kalirsa `category_path` atanmaz - gurultuyu belirleyici filtre haline
   * getirmemek icin. Diger filtreler (renk, fiyat, beden, marka) bu esikten
   * etkilenmez, cunku onlar zaten kendi ac k desenleriyle (regex/tam sozluk
   * eslesmesi) dogrulanir.
   */
  minConfidence?: number;
  /** Yumusak terimler (F-3); verilmezse `SEARCH_SOFT_TERMS` okunur. */
  softTerms?: boolean;
}

const DEFAULT_MIN_CONFIDENCE = 0.35;

/**
 * Kullanıcının ürün tarifine konuşma doğallığı katan, ancak katalogda
 * aranması gerekmeyen kelimeler. Gerçek ürün nitelikleri bu listede değildir.
 */
const CONVERSATIONAL_FILLER_WORDS: ReadonlySet<string> = new Set([
  "arıyorum",
  "arayışındayım",
  "istiyorum",
  "bakıyorum",
  "lazım",
  "alacağım",
  "almak",
  "bana",
  "ben",
  "bir",
  "bi",
  "merhaba",
  "selam",
  "lütfen",
]);

/**
 * Baglac/ifade kelimeleri (sozluk denetimi, karar 0176): basliklarda gecmez; zorunlu metin
 * olarak kalinca sonucu sifirliyordu ("ev için", "iphone uyumlu", "uygun fiyatlı"). Metinden
 * cikar ama guven oranina SAYILMAZ: kategori filtresi karari bugunku gibi kalir.
 */
const CONNECTOR_WORDS: ReadonlySet<string> = new Set([
  "için",
  "icin",
  "uyumlu",
  "ucuz",
  "uygun",
  "fiyatlı",
  "fiyatli",
  "çok",
  "cok",
  "şey",
  "şeyler",
  "destekli",
  // Seri sozcugu (karar 0292): "iPhone 15 serisi" gercek telefon basliklarinda gecmez ("Apple iPhone 15
  // 128 GB"); zorunlu metin olunca yalniz "... Serisi Uyumlu" aksesuar basliklarini eslestiriyordu.
  "seri",
  "serisi",
  "serisinde",
  "serisindeki",
  "serisinden",
  "serileri",
]);

function conversationalWord(token: string): string {
  return token.replace(/[^\p{L}\p{N}]+/gu, "");
}

/** Konuşma cümlesini katalog aramasında kullanılacak kısa ürün tarifine indirger. */
export function stripConversationalSearchFillers(text: string): string {
  return normalizeQueryText(text)
    .split(" ")
    .filter((token) => !CONVERSATIONAL_FILLER_WORDS.has(conversationalWord(token)))
    .join(" ");
}

const SIZE_NUMARA_RE = /(\d+)\s*numara/gu;
const SIZE_BEDEN_RE = /(\p{L}+)\s*beden/gu;

const BRAND_EXCLUDE_MARKERS = [
  "olmasın",
  "olmasin",
  "hariç",
  "haric",
  "değil",
  "degil",
  "dışında",
  "disinda",
];
/** Nitelik olumsuzlugu: onceki kelime zorunlu metinden cikar ("-siz" eki olumsuzluk degildir). */
const NEGATION_MARKERS: ReadonlySet<string> = new Set([
  ...BRAND_EXCLUDE_MARKERS,
  "olmayan",
  "olmadan",
]);
const BRAND_SKIP_MARKERS = ["tarzı", "tarzi", "gibi"];
const BRAND_CONTEXT_WINDOW = 16;

interface Span {
  start: number;
  end: number;
}

function overlapsAny(span: Span, spans: readonly Span[]): boolean {
  return spans.some((s) => span.start < s.end && span.end > s.start);
}

function markTokensConsumed(tokens: readonly Token[], consumed: boolean[], span: Span): void {
  tokens.forEach((token, i) => {
    if (token.start < span.end && token.end > span.start) {
      consumed[i] = true;
    }
  });
}

export function parseQueryText(
  text: string,
  lexiconEntries: readonly LexiconEntry[],
  options: ParseQueryOptions = {},
): QueryObject {
  const minConfidence = options.minConfidence ?? DEFAULT_MIN_CONFIDENCE;
  const normalized = normalizeQueryText(text);
  const tokens = tokenizeWithOffsets(normalized);
  const consumed = new Array<boolean>(tokens.length).fill(false);
  const consumedSpans: Span[] = [];

  const filters: QueryFilters = {};
  const colors = new Set<string>();
  const brandInclude = new Set<string>();
  const brandExclude = new Set<string>();
  let bestCategory: { normalized: string; weight: number } | undefined;

  // Fiyat: netlestirme cikaricisiyla AYNI sira ve anlam (`extract.ts`): once
  // konusma dili ("10 bine kadar", "5-10 bin arası", "yaklaşık 20 bin"; binler
  // uzunluk korunarak normalize edilir), sonra mevcut arama kaliplari. Bu
  // ifadeler suzgece cevrilir ve metin kapisina sizmaz.
  const conversational = extractConversationalBudget(normalized);
  if (conversational.budget !== null) {
    for (let i = 0; i < normalized.length; ) {
      if (conversational.rest[i] === " " && normalized[i] !== " ") {
        const start = i;
        while (i < normalized.length && conversational.rest[i] === " ") i += 1;
        const span: Span = { start, end: i };
        consumedSpans.push(span);
        markTokensConsumed(tokens, consumed, span);
      } else {
        i += 1;
      }
    }
    if (conversational.budget.minKurus !== null) filters.price_min = conversational.budget.minKurus;
    if (conversational.budget.maxKurus !== null) filters.price_max = conversational.budget.maxKurus;
  }
  for (const match of extractPricePatterns(conversational.rest)) {
    const span: Span = { start: match.start, end: match.end };
    if (overlapsAny(span, consumedSpans)) continue;
    consumedSpans.push(span);
    markTokensConsumed(tokens, consumed, span);
    if (match.priceMin !== undefined) filters.price_min = match.priceMin;
    if (match.priceMax !== undefined) filters.price_max = match.priceMax;
  }

  for (const m of normalized.matchAll(SIZE_NUMARA_RE)) {
    const span: Span = { start: m.index, end: m.index + m[0].length };
    if (overlapsAny(span, consumedSpans) || filters.size_norm !== undefined) continue;
    consumedSpans.push(span);
    markTokensConsumed(tokens, consumed, span);
    filters.size_norm = normalizeSizeToken(m[1] ?? "");
  }

  for (const m of normalized.matchAll(SIZE_BEDEN_RE)) {
    const span: Span = { start: m.index, end: m.index + m[0].length };
    if (overlapsAny(span, consumedSpans) || filters.size_norm !== undefined) continue;
    consumedSpans.push(span);
    markTokensConsumed(tokens, consumed, span);
    filters.size_norm = normalizeSizeToken(m[1] ?? "");
  }

  // En uzun sozluk eslesmesi once - kisa bir alt-dize (orn. "ayakkabı") daha
  // uzun bir kalibi (orn. "spor ayakkabı") boldugunde uzun olan kazanir.
  const lexiconMatches = findLexiconMatches(normalized, lexiconEntries).sort(
    (a, b) => b.end - b.start - (a.end - a.start),
  );

  for (const match of lexiconMatches) {
    const span: Span = { start: match.start, end: match.end };
    if (overlapsAny(span, consumedSpans)) continue;

    if (match.entry.kind === "color") {
      consumedSpans.push(span);
      markTokensConsumed(tokens, consumed, span);
      colors.add(match.entry.normalized);
      continue;
    }

    if (match.entry.kind === "category") {
      consumedSpans.push(span);
      markTokensConsumed(tokens, consumed, span);
      if (bestCategory === undefined || match.entry.weight > bestCategory.weight) {
        bestCategory = { normalized: match.entry.normalized, weight: match.entry.weight };
      }
      continue;
    }

    if (match.entry.kind === "brand") {
      const windowEnd = Math.min(normalized.length, span.end + BRAND_CONTEXT_WINDOW);
      const after = normalized.slice(span.end, windowEnd);

      if (BRAND_SKIP_MARKERS.some((marker) => after.includes(marker))) {
        // "nike tarzı" gibi betimleyici kullanim bir filtre talebi degildir;
        // esleme yapilmaz, kelime unparsed'a dusmeye devam eder.
        continue;
      }

      consumedSpans.push(span);
      markTokensConsumed(tokens, consumed, span);

      const excludeMarker = BRAND_EXCLUDE_MARKERS.find((marker) => after.includes(marker));
      if (excludeMarker !== undefined) {
        brandExclude.add(match.entry.normalized);
        const markerStart = span.end + after.indexOf(excludeMarker);
        const markerSpan: Span = { start: markerStart, end: markerStart + excludeMarker.length };
        consumedSpans.push(markerSpan);
        markTokensConsumed(tokens, consumed, markerSpan);
      } else {
        brandInclude.add(match.entry.normalized);
      }
    }
  }

  // "Ayakkabı arıyorum" ile "ayakkabı" aynı katalog niyetidir. Konuşma
  // dolgularını metin aramasına taşımak, ürün başlıklarında bu fiiller
  // bulunmadığı için geçerli kategori sonuçlarını sıfırlardı.
  tokens.forEach((token, index) => {
    if (consumed[index]) return;
    const word = conversationalWord(token.value);
    if (CONVERSATIONAL_FILLER_WORDS.has(word)) consumed[index] = true;
  });

  // Olumsuz nitelik ("kablosuz olmayan", "plastik değil"): nitelik ve olumsuzluk sözcüğü
  // ZORUNLU metin kapısına girmez. Aksi halde "olmayan" hiçbir başlıkta geçmediği için
  // sonuç sıfırlanır ve istenmeyen nitelik zorunlu olurdu (karar 0171 §4.4, 0176 Faz 2).
  // Ürün dışlanmaz; marka olumsuzluğu yukarıda brand_exclude ile ayrıca işlenir.
  tokens.forEach((token, index) => {
    if (consumed[index] || !NEGATION_MARKERS.has(conversationalWord(token.value))) return;
    consumed[index] = true;
    const previous = index - 1;
    if (previous >= 0 && !consumed[previous]) consumed[previous] = true;
  });

  const ignored = tokens.map(
    (token, index) => !consumed[index] && CONNECTOR_WORDS.has(conversationalWord(token.value)),
  );
  ignored.forEach((isIgnored, index) => {
    if (isIgnored) consumed[index] = true;
  });

  // Kullanim amaci / tercih (F-3): zorunlu metinden cikar, guven oranina baglac gibi SAYILMAZ.
  const softTerms: string[] = [];
  if (options.softTerms ?? searchSoftTermsEnabled()) {
    softTermMask(normalized, tokens, consumed).forEach((soft, index) => {
      if (!soft) return;
      consumed[index] = true;
      ignored[index] = true;
      softTerms.push(tokens[index]?.value ?? "");
    });
    // Konusma fiil kaliplari (plan A2): metin kapisindan cikar, soft_terms'e yazilmaz.
    verbFillerMask(normalized, tokens, consumed).forEach((filler, index) => {
      if (!filler) return;
      consumed[index] = true;
      ignored[index] = true;
    });
  }
  const counted = tokens.length - ignored.filter(Boolean).length;
  const consumedCount = consumed.filter((c, i) => c && !ignored[i]).length;
  const confidence = counted === 0 ? 0 : consumedCount / counted;

  if (colors.size > 0) filters.color = [...colors];
  if (bestCategory !== undefined && confidence >= minConfidence) {
    filters.category_path = bestCategory.normalized;
    // Kullanicinin kendi metni + sozluk eslesmesi (karar 0190); katalog varligi arama aninda
    // `verifyTextCategory` ile ayrica denetlenir.
    filters.category_source = "explicit_text_verified";
  }
  if (brandInclude.size > 0) filters.brand_include = [...brandInclude];
  if (brandExclude.size > 0) filters.brand_exclude = [...brandExclude];

  const unparsed = tokens
    .filter((_, i) => !consumed[i])
    .map((token) => token.value)
    .join(" ");

  return {
    intent: "browse",
    anchor: null,
    text,
    filters,
    style_tags: [],
    sort: "balanced",
    unparsed,
    confidence,
    text_slots: buildTextSlots(unparsed, lexiconEntries),
    ...(softTerms.length > 0 ? { soft_terms: softTerms } : {}),
  };
}
