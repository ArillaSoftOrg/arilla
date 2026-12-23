/**
 * Bilgi çıkarma doğrulaması (saf). Kabul koşulu: alıntı sayfada AYNEN geçer, değerdeki sayılar
 * alıntıdadır ve model kimliği alıntının yakınında ya da sayfa başlığında doğrulanır.
 */
import { VARIANT_WORDS } from "../search/query-shape.ts";
import type { Claim, Source } from "./types.ts";
import { measuredAttribute } from "./units.ts";

/** Alıntıdan önce modelin aranacağı en fazla sözcük sayısı. */
const WINDOW_WORDS = 120;
const MAX_QUOTE = 300;
/** Ürün başlığında aynı adın ayrı ürün olduğunu gösteren ekler (parfüm dahil). */
const EXTRA_VARIANTS = new Set([
  "elixir",
  "forte",
  "intense",
  "absolu",
  "extreme",
  "sport",
  "fe",
  "extrait",
  "elixir",
  "absolute",
]);

const fold = (value: string): string =>
  value
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/[’']/g, "'")
    .replace(/\s+/g, " ")
    .trim();

const tokens = (value: string): string[] => fold(value).match(/[\p{L}\p{N}]+\+?/gu) ?? [];

/** "4.000 mAh", "6,2 inç" → karşılaştırılabilir rakam dizileri. */
export function numbersIn(value: string): string[] {
  return (value.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) =>
    /^\d{1,3}(?:[.,]\d{3})+$/.test(n) ? n.replace(/[.,]/g, "") : n.replace(",", "."),
  );
}

const isVariant = (word: string): boolean => VARIANT_WORDS.has(word) || EXTRA_VARIANTS.has(word);

/**
 * Modeli adlandıran en kısa ardışık sözcük dizisi. Marka yazılmayabilir ("Sauvage"); çıplak sayı
 * önündeki adla birlikte aranır ("iphone 16", "16 GB" değil); ailedeki ek korunur ("air m4").
 */
function anchor(entity: string): string[] {
  const words = tokens(entity);
  const at = words.findIndex((w) => /\d/.test(w));
  if (at < 0) return words.length > 1 ? words.slice(1) : words;
  let from = /^\d+\+?$/.test(words[at] as string) ? Math.max(0, at - 1) : at;
  const family = words.slice(0, at).findIndex((w) => isVariant(w));
  if (family >= 0) from = Math.min(from, family);
  return words.slice(from);
}

interface Mention {
  start: number;
  end: number;
  /** Adın hemen ardından istenmemiş bir ek var ("S25 Ultra"): başka ürün. */
  variant: boolean;
}

/** "Air (13-inch, M4)" → "air m4": ekran boyutu adı bölmez. */
function withoutSizes(words: readonly string[]): string[] {
  const unit = (w: string | undefined) => w === "inch" || w === "inç" || w === "inc";
  return words.filter((w, i) => !unit(w) && !(/^\d+$/.test(w) && unit(words[i + 1])));
}

function mentions(
  entity: string,
  words: readonly string[],
  phrase: string[] = anchor(entity),
): Mention[] {
  const found: Mention[] = [];
  if (phrase.length === 0) return found;
  for (let i = 0; i + phrase.length <= words.length; i++) {
    const same = phrase.every(
      (p, k) => words[i + k] === p || (k === phrase.length - 1 && words[i + k] === `${p}+`),
    );
    if (!same) continue;
    const end = i + phrase.length;
    const plus = words[end - 1] !== phrase.at(-1);
    // Parfüm yan sürümü artikelle yazılır: "La Vie est Belle L'Extrait", "Libre L'Absolu".
    const article = words[end] === "l" || words[end] === "le";
    const next = (article ? words[end + 1] : words[end]) ?? "";
    found.push({ start: i, end, variant: plus || (isVariant(next) && !phrase.includes(next)) });
  }
  return found;
}

/** Aynı ürünün üretici ya da yabancı dildeki yazımları ("1996 Retro Nuptse"). */
export type Aliases = Readonly<Record<string, readonly string[]>>;

/** Adın ve takma adlarının geçişleri. */
function allMentions(entity: string, words: readonly string[], aliases: Aliases): Mention[] {
  return [entity, ...(aliases[entity] ?? [])].flatMap((name) => mentions(name, words));
}

/** Metinde modelin KENDİSİ geçiyor mu (yalnız başka sürümü geçiyorsa hayır). */
export function mentionsModel(entity: string, passage: string, aliases: Aliases = {}): boolean {
  return allMentions(entity, withoutSizes(tokens(passage)), aliases).some((m) => !m.variant);
}

/**
 * Takma ad kimliği DEĞİŞTİREMEZ: sayılar ve sürüm ekleri asıl adla aynı olmalı, en az bir ortak
 * sözcük taşımalı. Aksi hâlde plan modeli başka bir ürünü eş anlamlı diye sokabilirdi.
 */
export function sameIdentity(name: string, alias: string): boolean {
  const a = tokens(name);
  const b = tokens(alias);
  const marks = (words: string[]) =>
    words
      .filter((w) => /\d/.test(w) || isVariant(w))
      .sort()
      .join(" ");
  return b.length >= 2 && marks(a) === marks(b) && b.some((w) => a.includes(w) && w.length > 2);
}

/**
 * İstenen modelin kardeşi olan temel sürüm ("14T Pro" aranırken yalın "14T"): ayrı üründür.
 * Eksiz adda kardeş yoktur.
 */
function baseSibling(entity: string): string | null {
  const words = tokens(entity);
  let end = words.length;
  while (end > 1 && isVariant(words[end - 1] as string)) end--;
  const base = words.slice(0, end);
  return end < words.length && base.some((w) => /\d/.test(w)) ? base.join(" ") : null;
}

/** Lansman öncesi ya da doğrulanmamış bilgi dili (TR, EN, DE, FR): özellik kanıtı olamaz. */
const RUMOR =
  /söylenti|sızdırıl|iddia ed|bekleniyor|bekleniliyor|olması beklen|rumou?r|reportedly|allegedly|expected to|is expected|are expected|leaked|gerücht|davon aus|vermutlich|angeblich|devrait|rumeur/i;

/**
 * Aynı ailede yalnız kodla ayrılan modellerde ("Air M4" / "Air M5") kod tek başına da o modeli
 * adlandırır; sayfa "M4 models" yazar.
 */
function codeAlias(entity: string, entities: readonly string[]): string | null {
  const own = anchor(entity);
  const code = own.at(-1) ?? "";
  if (own.length < 2 || !/\p{L}\d|\d\p{L}/u.test(code)) return null;
  const sibling = entities.some((other) => {
    const phrase = anchor(other);
    return (
      other !== entity &&
      phrase.length === own.length &&
      phrase.at(-1) !== code &&
      phrase.slice(0, -1).join(" ") === own.slice(0, -1).join(" ")
    );
  });
  return sibling ? code : null;
}

const BOTH =
  /her iki|iki model|iki cihaz|iki telefon|both (?:models|phones|devices|laptops|chairs)/i;

/**
 * Alıntı kime ait: alıntı modeli adlandırıyorsa o; yoksa alıntıdan önceki EN YAKIN model adı; hiç
 * yoksa yalnız bu modeli adlandıran sayfa başlığı. Yan yana iki ad (tablo başlığı) belirsizdir.
 */
function attributed(
  entity: string,
  entities: readonly string[],
  quote: string,
  before: string,
  title: string,
  aliases: Aliases,
): boolean {
  // Tablo satırı sunucuda "[sütun başlığı] ..." diye yazılır: sahibi başlıktır.
  const column = /^\[([^\]]+)\]/.exec(before.slice(before.lastIndexOf("\n") + 1))?.[1];
  if (column && entities.some((e) => mentionsModel(e, column, aliases))) {
    return entities.filter((e) => mentionsModel(e, column, aliases)).join() === entity;
  }
  // "Her iki model de ..." yalnız başlığı tam olarak bu iki modeli adlandıran sayfada ikisine aittir.
  if (
    BOTH.test(quote) &&
    entities.length === 2 &&
    entities.every((e) => {
      const named = allMentions(e, withoutSizes(tokens(title)), aliases);
      return named.length > 0 && named.every((m) => !m.variant);
    })
  ) {
    return true;
  }
  // Kardeş yalnız yalın geçtiğinde sayılır; "14T Pro" içindeki "14T" kardeş değildir.
  const sibling = baseSibling(entity);
  const siblings = sibling && !entities.includes(sibling) ? [sibling] : [];
  const found = (words: readonly string[]) =>
    [...entities, ...siblings].flatMap((e) => {
      const alias = codeAlias(e, entities);
      const named = allMentions(e, words, aliases);
      const short = alias
        ? mentions(e, words, [alias]).filter((m) => !named.some((n) => n.end === m.end))
        : [];
      return [...named, ...short]
        .filter((m) => !(siblings.includes(e) && m.variant))
        .map((m) => ({ ...m, entity: e }));
    });
  const inQuote = withoutSizes(tokens(quote));
  const own = found(inQuote).filter((m) => m.entity === entity);
  if (own.some((m) => !m.variant)) return true;
  if (own.length > 0 || found(inQuote).length > 0) return false;
  // Başlık bu modeli yalnız başka bir sürümüyle anıyorsa sayfanın tamamı o sürüme aittir.
  const headline = allMentions(entity, withoutSizes(tokens(title)), aliases);
  if (headline.length > 0 && headline.every((m) => m.variant)) return false;
  const words = withoutSizes(tokens(before)).slice(-WINDOW_WORDS);
  const preceding = found(words).sort((a, b) => b.end - a.end);
  const nearest = preceding[0];
  if (nearest) {
    const beside = preceding.find((m) => m.entity !== nearest.entity);
    if (beside && nearest.start - beside.end <= 2) return false;
    return nearest.entity === entity && !nearest.variant;
  }
  const others = [...entities.filter((e) => e !== entity), ...siblings];
  return (
    mentionsModel(entity, title, aliases) && !others.some((e) => mentionsModel(e, title, aliases))
  );
}

/** Alıntı karşılaştırması noktalama ve satır sonundan bağımsız, sözcük sırasına sadıktır. */
function matchTokens(value: string): { word: string; at: number }[] {
  return [...value.matchAll(/\p{L}+|\p{N}+|\+/gu)].map((m) => ({ word: m[0], at: m.index }));
}

/** Alıntının sayfadaki geçişleri (en fazla 8). */
function occurrences(
  page: readonly { word: string; at: number }[],
  quote: string,
): { start: number; end: number }[] {
  const words = matchTokens(quote);
  if (words.length === 0 || words.map((w) => w.word).join("").length < 5) return [];
  const found: { start: number; end: number }[] = [];
  for (let i = 0; i + words.length <= page.length && found.length < 8; i++) {
    if (words.every((w, k) => page[i + k]?.word === w.word)) {
      const last = page[i + words.length - 1] as { word: string; at: number };
      found.push({ start: (page[i] as { at: number }).at, end: last.at + last.word.length });
    }
  }
  return found;
}

const PRICE = /[$€£₺]\s?\d|\d\s?(?:₺|€|£|TL\b|USD\b|EUR\b|dolar)/i;

export interface ClaimDraft {
  entity: string;
  attribute: string;
  value: string;
  quote: string;
  kind: string;
  criterion?: number;
}

export type ClaimRejection =
  | "unknown_entity"
  | "quote_missing"
  | "number_mismatch"
  | "wrong_model"
  | "rumor"
  | "brand_level"
  | "price";

export function validateClaims(
  drafts: readonly ClaimDraft[],
  source: Source,
  pageText: string,
  entities: readonly string[],
  aliases: Aliases = {},
): {
  claims: Omit<Claim, "id">[];
  rejected: ClaimRejection[];
  /** Teşhis için: reddedilen taslaklar. */
  refused: { reason: ClaimRejection; entity: string; quote: string }[];
} {
  // Satır sonları korunur: tablo satırı ve cümle sınırı onlara bakar.
  const page = pageText.split("\n").map(fold).join("\n");
  const pageWords = matchTokens(page);
  const claims: Omit<Claim, "id">[] = [];
  const rejected: ClaimRejection[] = [];
  const refused: { reason: ClaimRejection; entity: string; quote: string }[] = [];
  const refuse = (reason: ClaimRejection, draft: ClaimDraft) => {
    rejected.push(reason);
    refused.push({ reason, entity: draft.entity, quote: String(draft.quote).slice(0, 200) });
  };
  for (const draft of drafts) {
    // Model adı biraz farklı yazılmış olabilir ("Sauvage"): tek eşleşme varsa kabul edilir.
    const alike = entities.filter((e) => mentionsModel(e, draft.entity, aliases));
    const entity =
      entities.find((e) => fold(e) === fold(draft.entity)) ??
      (alike.length === 1 ? alike[0] : undefined);
    if (!entity) {
      refuse("unknown_entity", draft);
      continue;
    }
    // Yalnız marka adı ("Bosch") tek bir ürünü göstermez: teknik değer o markaya yazılamaz.
    if (draft.kind === "spec" && !entity.includes(" ") && !/\d/.test(entity)) {
      refuse("brand_level", draft);
      continue;
    }
    // Fiyat katalogdan gelir; üçüncü taraf mağaza fiyatı kanıt değildir.
    if (PRICE.test(draft.value)) {
      refuse("price", draft);
      continue;
    }
    const quote = fold(draft.quote);
    const places = quote.length <= MAX_QUOTE ? occurrences(pageWords, quote) : [];
    if (places.length === 0) {
      refuse("quote_missing", draft);
      continue;
    }
    const inQuote = new Set(numbersIn(draft.quote));
    if (numbersIn(draft.value).some((n) => !inQuote.has(n))) {
      refuse("number_mismatch", draft);
      continue;
    }
    // Alıntının geçtiği cümlenin tamamı söylenti dili taşımamalı.
    const firm = places.filter(({ start, end }) => {
      const head =
        page
          .slice(Math.max(0, start - 200), start)
          .split(/[.!?\n]/)
          .at(-1) ?? "";
      const tail = page.slice(end, end + 120).split(/[.!?\n]/)[0] ?? "";
      return !RUMOR.test(head + page.slice(start, end) + tail);
    });
    if (firm.length === 0 || RUMOR.test(quote)) {
      refuse("rumor", draft);
      continue;
    }
    // Aynı alıntı birkaç yerde geçebilir: bu modele ait bir geçiş yeterlidir.
    if (
      !firm.some((p) =>
        attributed(entity, entities, quote, page.slice(0, p.start), source.title, aliases),
      )
    ) {
      refuse("wrong_model", draft);
      continue;
    }
    claims.push({
      sourceId: source.id,
      entity,
      // `fold` karşılaştırma içindir (ı→i); görünen ad Türkçe harflerini korur.
      attribute: measuredAttribute(
        draft.attribute.toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim(),
        draft.value,
        draft.quote,
      ).slice(0, 60),
      value: draft.value.trim().slice(0, 120),
      quote: draft.quote.trim(),
      kind: draft.kind === "opinion" ? "opinion" : "spec",
      ...(Number.isInteger(draft.criterion) ? { criterion: draft.criterion } : {}),
    });
  }
  return { claims, rejected, refused };
}
