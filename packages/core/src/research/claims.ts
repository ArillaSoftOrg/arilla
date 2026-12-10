/**
 * Bilgi çıkarma doğrulaması (saf). Kabul koşulu: alıntı sayfada AYNEN geçer, değerdeki sayılar
 * alıntıdadır ve model kimliği alıntının yakınında ya da sayfa başlığında doğrulanır.
 */
import { VARIANT_WORDS } from "../search/query-shape.ts";
import type { Claim, Source } from "./types.ts";

/** Alıntıdan önce modelin aranacağı en fazla sözcük sayısı. */
const WINDOW_WORDS = 120;
const MAX_QUOTE = 300;
/** Ürün başlığında aynı adın ayrı ürün olduğunu gösteren ekler (parfüm dahil). */
const EXTRA_VARIANTS = new Set(["elixir", "intense", "absolu", "extreme", "sport", "fe"]);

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

function mentions(entity: string, words: readonly string[]): Mention[] {
  const phrase = anchor(entity);
  const found: Mention[] = [];
  if (phrase.length === 0) return found;
  for (let i = 0; i + phrase.length <= words.length; i++) {
    const same = phrase.every(
      (p, k) => words[i + k] === p || (k === phrase.length - 1 && words[i + k] === `${p}+`),
    );
    if (!same) continue;
    const end = i + phrase.length;
    const plus = words[end - 1] !== phrase.at(-1);
    const next = words[end] ?? "";
    found.push({ start: i, end, variant: plus || (isVariant(next) && !phrase.includes(next)) });
  }
  return found;
}

/** Metinde modelin KENDİSİ geçiyor mu (yalnız başka sürümü geçiyorsa hayır). */
export function mentionsModel(entity: string, passage: string): boolean {
  return mentions(entity, tokens(passage)).some((m) => !m.variant);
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
 * Alıntı kime ait: alıntı modeli adlandırıyorsa o; yoksa alıntıdan önceki EN YAKIN model adı; hiç
 * yoksa yalnız bu modeli adlandıran sayfa başlığı. Yan yana iki ad (tablo başlığı) belirsizdir.
 */
function attributed(
  entity: string,
  entities: readonly string[],
  quote: string,
  before: string,
  title: string,
): boolean {
  // Kardeş yalnız yalın geçtiğinde sayılır; "14T Pro" içindeki "14T" kardeş değildir.
  const sibling = baseSibling(entity);
  const siblings = sibling && !entities.includes(sibling) ? [sibling] : [];
  const found = (words: readonly string[]) =>
    [...entities, ...siblings].flatMap((e) =>
      mentions(e, words)
        .filter((m) => !(siblings.includes(e) && m.variant))
        .map((m) => ({ ...m, entity: e })),
    );
  const inQuote = tokens(quote);
  const own = mentions(entity, inQuote);
  if (own.some((m) => !m.variant)) return true;
  if (own.length > 0 || found(inQuote).length > 0) return false;
  const words = tokens(before).slice(-WINDOW_WORDS);
  const preceding = found(words).sort((a, b) => b.end - a.end);
  const nearest = preceding[0];
  if (nearest) {
    const beside = preceding.find((m) => m.entity !== nearest.entity);
    if (beside && nearest.start - beside.end <= 3) return false;
    return nearest.entity === entity && !nearest.variant;
  }
  const others = [...entities.filter((e) => e !== entity), ...siblings];
  return mentionsModel(entity, title) && !others.some((e) => mentionsModel(e, title));
}

export interface ClaimDraft {
  entity: string;
  attribute: string;
  value: string;
  quote: string;
  kind: string;
}

export type ClaimRejection =
  | "unknown_entity"
  | "quote_missing"
  | "number_mismatch"
  | "wrong_model"
  | "rumor";

export function validateClaims(
  drafts: readonly ClaimDraft[],
  source: Source,
  pageText: string,
  entities: readonly string[],
): {
  claims: Omit<Claim, "id">[];
  rejected: ClaimRejection[];
  /** Teşhis için: reddedilen taslaklar. */
  refused: { reason: ClaimRejection; entity: string; quote: string }[];
} {
  const page = fold(pageText);
  const claims: Omit<Claim, "id">[] = [];
  const rejected: ClaimRejection[] = [];
  const refused: { reason: ClaimRejection; entity: string; quote: string }[] = [];
  const refuse = (reason: ClaimRejection, draft: ClaimDraft) => {
    rejected.push(reason);
    refused.push({ reason, entity: draft.entity, quote: String(draft.quote).slice(0, 200) });
  };
  for (const draft of drafts) {
    // Model adı biraz farklı yazılmış olabilir ("Sauvage"): tek eşleşme varsa kabul edilir.
    const alike = entities.filter((e) => mentionsModel(e, draft.entity));
    const entity =
      entities.find((e) => fold(e) === fold(draft.entity)) ??
      (alike.length === 1 ? alike[0] : undefined);
    if (!entity) {
      refuse("unknown_entity", draft);
      continue;
    }
    const quote = fold(draft.quote);
    const at = quote.length >= 8 && quote.length <= MAX_QUOTE ? page.indexOf(quote) : -1;
    if (at < 0) {
      refuse("quote_missing", draft);
      continue;
    }
    const inQuote = new Set(numbersIn(draft.quote));
    if (numbersIn(draft.value).some((n) => !inQuote.has(n))) {
      refuse("number_mismatch", draft);
      continue;
    }
    // Alıntının geçtiği cümlenin tamamı söylenti dili taşımamalı.
    const sentence =
      (page
        .slice(Math.max(0, at - 200), at)
        .split(/[.!?\n]/)
        .at(-1) ?? "") + page.slice(at, at + quote.length + 120).split(/[.!?\n]/)[0];
    if (RUMOR.test(sentence) || RUMOR.test(quote)) {
      refuse("rumor", draft);
      continue;
    }
    if (!attributed(entity, entities, quote, page.slice(0, at), source.title)) {
      refuse("wrong_model", draft);
      continue;
    }
    claims.push({
      sourceId: source.id,
      entity,
      attribute: fold(draft.attribute).slice(0, 60),
      value: draft.value.trim().slice(0, 120),
      quote: draft.quote.trim(),
      kind: draft.kind === "opinion" ? "opinion" : "spec",
    });
  }
  return { claims, rejected, refused };
}
