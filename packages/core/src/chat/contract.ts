/**
 * Konusmali kesfin model sozlesmesi (docs/decisions/0074).
 *
 * Model ciktisi `unknown`dir; `parseModelTurn` gecmeden hicbir yere yazilmaz.
 * Iki eylem:
 * - `clarify`: tek soru + secenekler. `intent` yoktur.
 * - `search`: `SearchIntentPatch`. Model TAM niyeti degil YAMAYI dondurur; birlestirme
 *   sunucuda (`mergeSearchIntent`) deterministiktir.
 *
 * Model hicbir zaman urun, fiyat, stok, SQL ya da kimlik uretmez; `intent` yalnizca
 * kullanicinin soyledigi arama kisitlarini tasir ve katalog arama katmanindan gecer.
 *
 * Gemini `response_format` JSON Schema altkumesi sinirli oldugu icin sema duzdur
 * (nullable alanlar, `attributes` anahtar-deger LISTESI). Bu dosya hem semayi hem
 * ayni kurallari uygulayan dogrulayiciyi tasir; ikisi birlikte degisir.
 */

import { cleanImageSummary, IMAGE_SUMMARY_MAX } from "./image-context.ts";
import {
  exactQueryOf,
  IMAGE_IDENTITY_SCHEMA,
  type ImageIdentityMeta,
  imageIdentityMetaOf,
} from "./image-identity.ts";
import type { Need } from "./need/need.ts";

export const CHAT_LIMITS = {
  message: 400,
  queryChars: 120,
  shortText: 60,
  optionLabel: 60,
  optionDescription: 120,
  optionValue: 60,
  questionTitle: 160,
  questionId: 40,
  maxOptions: 6,
  minOptions: 2,
  maxList: 5,
  maxAttributes: 6,
  maxPriceTry: 10_000_000,
} as const;

/** Modelin kaldirabilecegi niyet alanlari. */
export const REMOVABLE_FIELDS = [
  "category",
  "brand",
  "excludeBrands",
  "colors",
  "size",
  "priceMin",
  "priceMax",
  "attributes",
  "sort",
] as const;
export type RemovableField = (typeof REMOVABLE_FIELDS)[number];

/**
 * Yeni mesajin onceki aramayla iliskisi (karar 0199). Yok ise eski sozlesme gecerlidir
 * (`reset` = bagimsiz yeni arama, aksi halde daraltma; karar 0074).
 * - `refine`: ayni aramanin daraltilmasi.
 * - `new_independent`: baska bir urun konusu; onceki kisitlarin hicbiri tasinmaz.
 * - `new_related`: baska urun ama konusma suruyor ("ayni butceyle mont", "buna uygun sarj
 *   cihazi"); yalnizca `carry` ile ACIKCA surdurulen kisitlar tasinir.
 */
export const INTENT_RELATIONS = ["refine", "new_independent", "new_related"] as const;
export type IntentRelation = (typeof INTENT_RELATIONS)[number];

/** `carry` ile tasinabilen alanlar (kategori ve sorgu hicbir zaman tasinmaz). */
export const CARRYABLE_FIELDS = REMOVABLE_FIELDS.filter(
  (field): field is Exclude<RemovableField, "category"> => field !== "category",
);
export type CarryableField = (typeof CARRYABLE_FIELDS)[number];

/** Gecerli bir secenek `value`su: kullanici "onceki tercihleri koru" ya da "sifirdan ara" dedi. */
export const CARRY_FILTERS_VALUE = "carry_filters";
export const FRESH_SEARCH_VALUE = "fresh_search";
/** Iliski sorusunun kimligi (`ClarifyQuestion.id`). */
export const RELATION_QUESTION_ID = "carry_filters";

export type SortPreference = "cheapest" | "balanced";

/** Normalize edilmis, birlestirilmis arama niyeti. Fiyatlar TL (tam sayi); adapter kurusa cevirir. */
export interface SearchIntent {
  query: string;
  category: string | null;
  brand: string | null;
  excludeBrands: string[];
  colors: string[];
  size: string | null;
  priceMin: number | null;
  priceMax: number | null;
  attributes: Record<string, string>;
  sort: SortPreference | null;
  /** Karar 0305: kullanicinin buyuk olasilikla kastetmedigi alt tur sozcukleri (yalniz siralama). */
  secondaryTerms?: string[];
  /** Karar 0340: fotografta taninan tam urun sorgusu (marka + model); once bu aranir. */
  exactQuery?: string;
}

/** Modelin dondurdugu yama: yalnizca verilen alanlar degisir. */
export interface SearchIntentPatch {
  /** true: onceki niyet atilir (yeni konu). */
  reset: boolean;
  /** true: tum kisitlar (marka, renk, fiyat...) temizlenir, sorgu metni kalir. */
  clear: boolean;
  query?: string;
  category?: string;
  brand?: string;
  excludeBrands?: string[];
  colors?: string[];
  size?: string;
  priceMin?: number;
  priceMax?: number;
  attributes?: Record<string, string>;
  sort?: SortPreference;
  secondaryTerms?: string[];
  exactQuery?: string;
  remove: RemovableField[];
  /** Karar 0199. Yoksa eski davranis (geriye uyumluluk). */
  relation?: IntentRelation;
  /** Yalniz `new_related`: onceki niyetten tasinacak alanlar (sunucu kullanici metniyle dogrular). */
  carry?: CarryableField[];
}

export interface ClarifyOption {
  label: string;
  description?: string;
  value: string;
  /** Karar 0283: "fark etmez / sen sec" secenegi; secilirse karar yapay zekaya birakilmis sayilir. */
  any?: true;
  /** Karar 0283: modelin bu secenek icin tahmini payi (0..1); yalniz model tahmini, sinirlanir. */
  share?: number;
}

/** Karar 0283: soru bicimi. `open` = secenek yok, serbest metin; `multi` = birden fazla secilebilir. */
export type ClarifyMode = "single" | "multi" | "open";
export const CLARIFY_MODES: readonly ClarifyMode[] = ["single", "multi", "open"];

export interface ClarifyQuestion {
  id: string;
  title: string;
  options: ClarifyOption[];
  allowCustomAnswer: boolean;
  skippable: boolean;
  /** Karar 0283: serbest, kucuk harfli facet adi (kategoriden bagimsiz). Eski kayitlarda yok. */
  facet?: string;
  mode?: ClarifyMode;
  /** Modelin bu sorunun karar icin onemi tahmini (0..1); yalniz model tahmini, sinirlanir. */
  importance?: number;
}

/** Plan F2 (C): modelin arama turunda onerdigi netlestirme sorusunun turu. */
export const SUGGESTED_FACETS = ["use_case", "style", "type", "recipient", "occasion"] as const;
export type SuggestedFacet = (typeof SUGGESTED_FACETS)[number];

/**
 * Modelin AYNI arama ciktisinda onerdigi soru (ek cagri yok). Soruyu sorup sormamaya politika
 * (`decideClarification`) karar verir; secenek cevabi normal soru akisiyla modele gider.
 */
export interface SuggestedQuestion {
  facet: string;
  question: ClarifyQuestion;
}

/**
 * `imageSummary`: yalnizca gorselli turlarda (karar 0091) modelin urettigi kisa,
 * nesnel urun ozeti; saklanir ve takip turlarinda gorselin yerine baglama girer.
 */
export type ModelTurn =
  | { action: "clarify"; message: string; question: ClarifyQuestion; imageSummary?: string }
  | {
      action: "search";
      message: string;
      intent: SearchIntentPatch;
      imageSummary?: string;
      /** Karar 0357: fotograftan cikan kimligin guven duzeyi (metin yok; denetim ve dis kesif karari icin). */
      imageIdentity?: ImageIdentityMeta;
      /** Plan F2 (C), `CHAT_MODEL_QUESTION=on`: istege bagli soru onerisi. */
      suggestedQuestion?: SuggestedQuestion;
      /** Oneri vardi ama gecersizdi (yalniz sayilir; tur reddedilmez). */
      suggestedQuestionRejected?: true;
    }
  /** Karar 0203: ham cevap; icerigi `validateAnswer` dogrular, o gecmeden kullaniciya gitmez. */
  | { action: "answer"; message: string; answer: Record<string, unknown>; imageSummary?: string }
  /** Karar 0344: aramasiz cevap (bilgi, sohbet, desteklenmeyen istek, arastirma girisi). */
  | { action: "reply"; message: string; need: Need | null; imageSummary?: string };

/** Karar 0283: "Farkli bir kategoriye geciyorum" gibi mekanik gecis cumleleri kullaniciya gosterilmez. */
const TRANSITION_SENTENCE_RE =
  /(?:farklı|farkli|başka|baska|yeni)\s+(?:bir\s+)?(?:kategori|konu|ürün grubu|urun grubu)\p{L}*[^.!?]{0,40}?\s(?:geç|gec|bak|başl|basl)\p{L}*/iu;

export function stripTransitionPhrases(message: string | null): string | null {
  if (message === null) return null;
  const sentences = message.match(/[^.!?]+[.!?]*\s*/gu) ?? [message];
  const kept = sentences.filter((sentence) => !TRANSITION_SENTENCE_RE.test(sentence));
  const text = kept.join("").trim();
  if (text !== "") return text;
  return message.trim() === "" ? message : "Aramanı güncelledim.";
}

export type ModelTurnRejection =
  | "not_object"
  | "bad_action"
  | "bad_message"
  | "bad_question"
  | "bad_intent";

export type ParsedModelTurn =
  | { ok: true; turn: ModelTurn }
  | { ok: false; reason: ModelTurnRejection };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Model ciktisinda baglanti/adres olamaz (urun ve link katalogdan gelir). */
const URL_RE = /(?:https?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|net|org|tr|io|co)\b)/i;

/** Kontrol karakterleri ve cok bosluk atilir; ust sinirda kesilir. Bos kalirsa null. */
export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  let text = "";
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    text += code < 32 || code === 127 ? " " : char;
  }
  text = text.replace(/\s+/g, " ").trim();
  if (text.length === 0) return null;
  return text.length > max ? text.slice(0, max).trimEnd() : text;
}

function cleanList(value: unknown, itemMax: number): string[] | null {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const item of value) {
    const text = cleanText(item, itemMax);
    if (text !== null && !out.includes(text)) out.push(text);
  }
  return out.slice(0, CHAT_LIMITS.maxList);
}

function cleanPrice(value: unknown): number | null | "invalid" {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) return "invalid";
  const rounded = Math.round(value);
  if (rounded < 0 || rounded > CHAT_LIMITS.maxPriceTry) return "invalid";
  return rounded;
}

/**
 * `attributes`: nesne ya da `[{key, value}]` listesi (Gemini semasi liste kullanir).
 * Sayi ve uzunluk siniri uygulanir.
 */
function cleanAttributes(value: unknown): Record<string, string> | null {
  if (value === null || value === undefined) return {};
  const entries: [unknown, unknown][] = [];
  if (Array.isArray(value)) {
    for (const item of value) {
      if (!isRecord(item)) return null;
      entries.push([item.key, item.value]);
    }
  } else if (isRecord(value)) {
    entries.push(...Object.entries(value));
  } else {
    return null;
  }
  const out: Record<string, string> = {};
  for (const [rawKey, rawValue] of entries) {
    const key = cleanText(rawKey, CHAT_LIMITS.questionId);
    const val = cleanText(rawValue, CHAT_LIMITS.shortText);
    if (key === null || val === null) continue;
    out[key] = val;
    if (Object.keys(out).length >= CHAT_LIMITS.maxAttributes) break;
  }
  return out;
}

function parseIntentPatch(raw: unknown): SearchIntentPatch | null {
  if (!isRecord(raw)) return null;
  const patch: SearchIntentPatch = {
    reset: raw.reset === true,
    clear: raw.clear === true,
    remove: [],
  };

  if (raw.query !== null && raw.query !== undefined) {
    const query = cleanText(raw.query, CHAT_LIMITS.queryChars);
    if (query === null) return null;
    patch.query = query;
  }
  for (const key of ["category", "brand", "size"] as const) {
    const value = raw[key];
    if (value === null || value === undefined) continue;
    const text = cleanText(value, CHAT_LIMITS.shortText);
    if (text !== null) patch[key] = text;
  }
  const exclude = cleanList(raw.excludeBrands, CHAT_LIMITS.shortText);
  const colors = cleanList(raw.colors, CHAT_LIMITS.shortText);
  if (exclude === null || colors === null) return null;
  if (exclude.length > 0) patch.excludeBrands = exclude;
  if (colors.length > 0) patch.colors = colors;

  const min = cleanPrice(raw.priceMin);
  const max = cleanPrice(raw.priceMax);
  if (min === "invalid" || max === "invalid") return null;
  if (min !== null) patch.priceMin = min;
  if (max !== null) patch.priceMax = max;

  const attributes = cleanAttributes(raw.attributes);
  if (attributes === null) return null;
  if (Object.keys(attributes).length > 0) patch.attributes = attributes;

  if (raw.sort === "cheapest" || raw.sort === "balanced") patch.sort = raw.sort;
  else if (raw.sort !== null && raw.sort !== undefined) return null;

  if (raw.remove !== null && raw.remove !== undefined) {
    if (!Array.isArray(raw.remove)) return null;
    for (const item of raw.remove) {
      // Bilinmeyen alan adi sessizce atilir; model yeni alan uyduramaz.
      if (REMOVABLE_FIELDS.includes(item as RemovableField)) {
        patch.remove.push(item as RemovableField);
      }
    }
  }
  // Karar 0199: gecersiz `relation`/`carry` yamayi REDDETMEZ; alan yok sayilir (eski davranis).
  if (INTENT_RELATIONS.includes(raw.relation as IntentRelation)) {
    patch.relation = raw.relation as IntentRelation;
  }
  if (Array.isArray(raw.carry)) {
    const carry: CarryableField[] = [];
    for (const item of raw.carry) {
      if (CARRYABLE_FIELDS.includes(item as CarryableField) && !carry.includes(item)) {
        carry.push(item as CarryableField);
      }
    }
    if (carry.length > 0) patch.carry = carry;
  }
  return patch;
}

/** Model ciktisindaki ve saklanan soruyu ayni kurallarla dogrular. */
export function parseClarifyQuestion(raw: unknown): ClarifyQuestion | null {
  if (!isRecord(raw)) return null;
  const id = cleanText(raw.id, CHAT_LIMITS.questionId);
  const title = cleanText(raw.title, CHAT_LIMITS.questionTitle);
  if (id === null || title === null || !Array.isArray(raw.options)) return null;

  const options: ClarifyOption[] = [];
  const seen = new Set<string>();
  for (const item of raw.options) {
    if (!isRecord(item)) return null;
    const label = cleanText(item.label, CHAT_LIMITS.optionLabel);
    const value = cleanText(item.value, CHAT_LIMITS.optionValue);
    if (label === null || value === null || seen.has(value)) return null;
    seen.add(value);
    const description = cleanText(item.description, CHAT_LIMITS.optionDescription);
    const share = unit(item.share);
    options.push({
      label,
      ...(description === null ? {} : { description }),
      value,
      ...(item.any === true ? { any: true as const } : {}),
      ...(share === null ? {} : { share }),
    });
  }
  const mode = CLARIFY_MODES.find((m) => m === raw.mode);
  // Acik uclu soru (karar 0283) seceneksizdir; digerleri 2-6 secenek ister.
  const bounded =
    options.length >= CHAT_LIMITS.minOptions && options.length <= CHAT_LIMITS.maxOptions;
  if (!(bounded || (mode === "open" && options.length === 0))) return null;
  const facet = parseFacetName(raw.facet);
  const importance = unit(raw.importance);
  return {
    id,
    title,
    options,
    // Kullanici hicbir zaman bir soruya hapsolmaz: model bunlari kapatamaz.
    allowCustomAnswer: true,
    skippable: true,
    ...(facet === null ? {} : { facet }),
    ...(mode === undefined ? {} : { mode }),
    ...(importance === null ? {} : { importance }),
  };
}

/** 0..1 araligina sinirlanan sayi; sayi degilse `null`. */
function unit(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(1, Math.max(0, value));
}

const FACET_NAME_RE = /^[a-z][a-z0-9_]{1,31}$/;

/** Serbest facet adi: kucuk harfli snake_case; gecersizse `null` (soru yine gecerlidir). */
export function parseFacetName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return FACET_NAME_RE.test(name) ? name : null;
}

/**
 * Soru onerisini dogrular: bilinen facet, gecerli soru (2-5 secenek). `undefined` = oneri yok,
 * `null` = oneri vardi ama gecersiz.
 */
export function parseSuggestedQuestion(raw: unknown): SuggestedQuestion | null | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isRecord(raw)) return null;
  // Karar 0283: facet artik serbest ad (eski bes ad da gecerli); kategoriye ozel liste yoktur.
  const facet = parseFacetName(raw.facet);
  if (facet === null) return null;
  if (!Array.isArray(raw.options) || raw.options.length < 2 || raw.options.length > 5) return null;
  const question = parseClarifyQuestion({
    id: `model_${facet}`.slice(0, CHAT_LIMITS.questionId),
    title: raw.title,
    facet,
    mode: raw.mode,
    importance: raw.importance,
    options: raw.options.map((option) =>
      isRecord(option)
        ? {
            label: option.label,
            value: option.value,
            description: null,
            any: option.any,
            share: option.share,
          }
        : option,
    ),
  });
  return question === null ? null : { facet, question };
}

/** Modelin ham ciktisini dogrular. Asla firlatmaz. */
export function parseModelTurn(raw: unknown): ParsedModelTurn {
  if (!isRecord(raw)) return { ok: false, reason: "not_object" };
  // Model hicbir alanda baglanti uretemez: butun cikti reddedilir (yedek arama calisir).
  // Karar 0308: `guidance` kendi dogrulayicisindan gecer (baglanti iceren parca yalniz dusurulur).
  const { guidance: _guidance, ...withoutGuidance } = raw;
  if (URL_RE.test(JSON.stringify(withoutGuidance))) return { ok: false, reason: "bad_message" };
  const message = stripTransitionPhrases(cleanText(raw.message, CHAT_LIMITS.message));
  // Gecersiz/bos ozet turu reddetmez: ozet yalnizca atilir (takipte gorsel yeniden eklenir).
  const summary = cleanImageSummary(raw.image_summary);
  const imageSummary = summary === undefined ? {} : { imageSummary: summary };

  if (raw.action === "clarify") {
    if (message === null) return { ok: false, reason: "bad_message" };
    const question = parseClarifyQuestion(raw.question);
    if (question === null) return { ok: false, reason: "bad_question" };
    return { ok: true, turn: { action: "clarify", message, question, ...imageSummary } };
  }
  if (raw.action === "search") {
    if (message === null) return { ok: false, reason: "bad_message" };
    const intent = parseIntentPatch(raw.intent);
    if (intent === null) return { ok: false, reason: "bad_intent" };
    const exactQuery = exactQueryOf(raw.image_identity);
    if (exactQuery !== undefined) intent.exactQuery = exactQuery;
    // Gecersiz soru onerisi turu reddetmez: yalniz atilir ve sayilir.
    const suggested = parseSuggestedQuestion(raw.suggested_question);
    const extra =
      suggested === undefined
        ? {}
        : suggested === null
          ? { suggestedQuestionRejected: true as const }
          : { suggestedQuestion: suggested };
    const identityMeta = imageIdentityMetaOf(raw.image_identity);
    const imageIdentity = identityMeta === undefined ? {} : { imageIdentity: identityMeta };
    return {
      ok: true,
      turn: { action: "search", message, intent, ...imageSummary, ...imageIdentity, ...extra },
    };
  }
  // Karar 0203: sonuc cevabi. Ham `answer` burada yalnizca bicim olarak gecer; icerigi
  // `validateAnswer` (answer.ts) urun gerceklerine karsi dogrular. Gerceksiz tur kabul edilmez
  // (`interpretTurn`).
  if (raw.action === "answer") {
    if (!isRecord(raw.answer)) return { ok: false, reason: "bad_intent" };
    return {
      ok: true,
      turn: { action: "answer", message: message ?? "", answer: raw.answer, ...imageSummary },
    };
  }
  // Karar 0344: yalniz `withNeed` semasinda bulunur; niyet eslesmesini `interpretTurn` denetler.
  if (raw.action === "reply") {
    if (message === null) return { ok: false, reason: "bad_message" };
    return { ok: true, turn: { action: "reply", message, need: null, ...imageSummary } };
  }
  return { ok: false, reason: "bad_action" };
}

const ANSWER_FIELDS = ["title", "price", "brand", "store", "offer_count"] as const;

/**
 * `answer: true` (karar 0203; yalniz urun gerceklerinin verildigi turlar): `answer` eylemi ve
 * `answer` alani eklenir. Verilmezse sema ve davranis oncekiyle AYNIDIR.
 */
export function buildModelTurnSchema(
  options: {
    imageSummary?: boolean;
    answer?: boolean;
    suggestedQuestion?: boolean;
    /** Karar 0283 (`CHAT_CLARIFY_V2`): soru facet/bicim/onem ve secenek payi alanlari. */
    clarifyV2?: boolean;
  } = {},
): Record<string, unknown> {
  const schema = buildBaseModelTurnSchema(options);
  if (options.suggestedQuestion && !options.answer) {
    // Plan F2 (C): istege bagli soru onerisi; yalniz bayrak acikken semaya girer.
    const properties = schema.properties as Record<string, Record<string, unknown>>;
    properties.suggested_question = {
      type: ["object", "null"],
      additionalProperties: false,
      required: options.clarifyV2
        ? ["facet", "title", "mode", "importance", "options"]
        : ["facet", "title", "options"],
      properties: {
        facet: options.clarifyV2
          ? { type: "string", maxLength: 32 }
          : { type: "string", enum: [...SUGGESTED_FACETS] },
        ...(options.clarifyV2 ? V2_QUESTION_PROPERTIES : {}),
        title: { type: "string", maxLength: CHAT_LIMITS.questionTitle },
        options: {
          type: "array",
          minItems: 2,
          maxItems: 5,
          items: {
            type: "object",
            additionalProperties: false,
            required: options.clarifyV2 ? ["label", "value", "any", "share"] : ["label", "value"],
            properties: {
              label: { type: "string", maxLength: CHAT_LIMITS.optionLabel },
              value: { type: "string", maxLength: CHAT_LIMITS.optionValue },
              ...(options.clarifyV2 ? V2_OPTION_PROPERTIES : {}),
            },
          },
        },
      },
    };
    (schema.required as string[]).push("suggested_question");
  }
  if (!options.answer) return schema;
  const properties = schema.properties as Record<string, Record<string, unknown>>;
  (properties.action as { enum: string[] }).enum = ["clarify", "search", "answer"];
  properties.answer = {
    type: ["object", "null"],
    additionalProperties: false,
    required: ["paragraphs"],
    properties: {
      paragraphs: {
        type: "array",
        maxItems: 3,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["text", "evidence"],
          properties: {
            text: { type: "string", maxLength: 900 },
            evidence: {
              type: "array",
              maxItems: 8,
              items: {
                type: "object",
                additionalProperties: false,
                required: ["item", "field", "quote"],
                properties: {
                  item: { type: "string", maxLength: 4 },
                  field: { type: "string", enum: [...ANSWER_FIELDS] },
                  quote: { type: "string", maxLength: 100 },
                },
              },
            },
          },
        },
      },
    },
  };
  (schema.required as string[]).push("answer");
  return schema;
}

/**
 * Gemini `response_format.schema`. `parseModelTurn` ayni kurallari yeniden uygular.
 * `imageSummary: true` (yalnizca gorselli turlar, karar 0091) `image_summary` alanini
 * ekler; metin turlarinin semasi ve davranisi degismez.
 */
const V2_QUESTION_PROPERTIES = {
  // Model yalniz tek/coklu secim uretir; `open` sunucu tarafindan (yonlendirici) uretilir.
  mode: { type: "string", enum: ["single", "multi"] },
  importance: { type: "number", minimum: 0, maximum: 1 },
} as const;

const V2_OPTION_PROPERTIES = {
  any: { type: "boolean" },
  share: { type: "number", minimum: 0, maximum: 1 },
} as const;

function buildBaseModelTurnSchema(
  options: { imageSummary?: boolean; clarifyV2?: boolean } = {},
): Record<string, unknown> {
  const nullableString = (maxLength: number) => ({ type: ["string", "null"], maxLength });
  return {
    type: "object",
    additionalProperties: false,
    required: options.imageSummary
      ? ["action", "message", "question", "intent", "image_identity", "image_summary"]
      : ["action", "message", "question", "intent"],
    properties: {
      action: { type: "string", enum: ["clarify", "search"] },
      message: { type: "string", maxLength: CHAT_LIMITS.message },
      question: {
        type: ["object", "null"],
        additionalProperties: false,
        required: options.clarifyV2
          ? ["id", "facet", "title", "mode", "importance", "options"]
          : ["id", "title", "options"],
        properties: {
          id: { type: "string", maxLength: CHAT_LIMITS.questionId },
          ...(options.clarifyV2 ? { facet: { type: "string", maxLength: 32 } } : {}),
          title: { type: "string", maxLength: CHAT_LIMITS.questionTitle },
          ...(options.clarifyV2 ? V2_QUESTION_PROPERTIES : {}),
          options: {
            type: "array",
            minItems: CHAT_LIMITS.minOptions,
            maxItems: CHAT_LIMITS.maxOptions,
            items: {
              type: "object",
              additionalProperties: false,
              required: options.clarifyV2
                ? ["label", "description", "value", "any", "share"]
                : ["label", "description", "value"],
              properties: {
                label: { type: "string", maxLength: CHAT_LIMITS.optionLabel },
                description: nullableString(CHAT_LIMITS.optionDescription),
                value: { type: "string", maxLength: CHAT_LIMITS.optionValue },
                ...(options.clarifyV2 ? V2_OPTION_PROPERTIES : {}),
              },
            },
          },
        },
      },
      intent: {
        type: ["object", "null"],
        additionalProperties: false,
        required: [
          "reset",
          "clear",
          "query",
          "category",
          "brand",
          "excludeBrands",
          "colors",
          "size",
          "priceMin",
          "priceMax",
          "attributes",
          "sort",
          "remove",
          "relation",
          "carry",
        ],
        properties: {
          reset: { type: "boolean" },
          clear: { type: "boolean" },
          query: nullableString(CHAT_LIMITS.queryChars),
          category: nullableString(CHAT_LIMITS.shortText),
          brand: nullableString(CHAT_LIMITS.shortText),
          excludeBrands: {
            type: "array",
            items: { type: "string" },
            maxItems: CHAT_LIMITS.maxList,
          },
          colors: { type: "array", items: { type: "string" }, maxItems: CHAT_LIMITS.maxList },
          size: nullableString(CHAT_LIMITS.shortText),
          priceMin: { type: ["integer", "null"] },
          priceMax: { type: ["integer", "null"] },
          attributes: {
            type: "array",
            maxItems: CHAT_LIMITS.maxAttributes,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["key", "value"],
              properties: {
                key: { type: "string", maxLength: CHAT_LIMITS.questionId },
                value: { type: "string", maxLength: CHAT_LIMITS.shortText },
              },
            },
          },
          sort: { type: ["string", "null"], enum: ["cheapest", "balanced", null] },
          remove: { type: "array", items: { type: "string", enum: [...REMOVABLE_FIELDS] } },
          relation: { type: ["string", "null"], enum: [...INTENT_RELATIONS, null] },
          carry: { type: "array", items: { type: "string", enum: [...CARRYABLE_FIELDS] } },
        },
      },
      ...(options.imageSummary
        ? {
            image_identity: IMAGE_IDENTITY_SCHEMA,
            image_summary: nullableString(IMAGE_SUMMARY_MAX),
          }
        : {}),
    },
  };
}

/** Karar 0305 (`CHAT_SUBTYPE_INTENT=on`): ciktinin KOKUNE `secondaryTerms` alanini ekler. Niyetin
 * icinde degil, cunku netlestirme turunda niyet yoktur ve son aramayi bazen sunucu kurar. */
export function withSecondaryTerms<T extends object>(schema: T): T {
  const copy = structuredClone(schema) as {
    required?: string[];
    properties?: Record<string, unknown>;
  };
  if (copy.properties) {
    copy.required = [...(copy.required ?? []), "secondaryTerms"];
    copy.properties.secondaryTerms = { type: "array", items: { type: "string" }, maxItems: 6 };
  }
  return copy as T;
}

/** Model ciktisinin kokundeki alt tur sozcukleri; yoksa ya da gecersizse undefined. */
export function parseSecondaryTerms(raw: unknown): string[] | undefined {
  if (!isRecord(raw)) return undefined;
  const terms = cleanList(raw.secondaryTerms ?? [], CHAT_LIMITS.shortText);
  return terms?.length ? terms : undefined;
}
