/**
 * Bilgi çıkarma doğrulaması (saf). Kabul koşulu: alıntı sayfada AYNEN geçer, değerdeki sayılar
 * alıntıdadır ve model kimliği alıntının yakınında ya da sayfa başlığında doğrulanır.
 */
import { VARIANT_WORDS } from "../search/query-shape.ts";
import type { Claim, Source } from "./types.ts";

const WINDOW = 700;
const MAX_QUOTE = 300;

const fold = (value: string): string =>
  value.toLocaleLowerCase("tr-TR").replace(/[’']/g, "'").replace(/\s+/g, " ").trim();

const tokens = (value: string): string[] => fold(value).match(/[\p{L}\p{N}+]+/gu) ?? [];

/** "4.000 mAh", "6,2 inç" → karşılaştırılabilir rakam dizileri. */
export function numbersIn(value: string): string[] {
  return (value.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) =>
    /^\d{1,3}(?:[.,]\d{3})+$/.test(n) ? n.replace(/[.,]/g, "") : n.replace(",", "."),
  );
}

/**
 * Metinde modelin KENDİSİ geçiyor mu: model sözcükleri (rakam taşıyanlar) var ve hemen ardından
 * istenmemiş bir sürüm eki ("S25 Ultra", "16 Pro") gelmiyor.
 */
export function mentionsModel(entity: string, passage: string): boolean {
  const wanted = tokens(entity);
  const found = tokens(passage);
  const models = wanted.filter((t) => /\d/.test(t));
  const keys = models.length > 0 ? models : wanted;
  return keys.every((key) =>
    found.some((token, i) => {
      if (token !== key) return false;
      const next = found[i + 1] ?? "";
      return !(VARIANT_WORDS.has(next) || next === "+") || wanted.includes(next);
    }),
  );
}

export interface ClaimDraft {
  entity: string;
  attribute: string;
  value: string;
  quote: string;
  kind: string;
}

export type ClaimRejection = "unknown_entity" | "quote_missing" | "number_mismatch" | "wrong_model";

export function validateClaims(
  drafts: readonly ClaimDraft[],
  source: Source,
  pageText: string,
  entities: readonly string[],
): { claims: Omit<Claim, "id">[]; rejected: ClaimRejection[] } {
  const page = fold(pageText);
  const claims: Omit<Claim, "id">[] = [];
  const rejected: ClaimRejection[] = [];
  for (const draft of drafts) {
    const entity = entities.find((e) => fold(e) === fold(draft.entity));
    if (!entity) {
      rejected.push("unknown_entity");
      continue;
    }
    const quote = fold(draft.quote);
    const at = quote.length >= 8 && quote.length <= MAX_QUOTE ? page.indexOf(quote) : -1;
    if (at < 0) {
      rejected.push("quote_missing");
      continue;
    }
    const inQuote = new Set(numbersIn(draft.quote));
    if (numbersIn(draft.value).some((n) => !inQuote.has(n))) {
      rejected.push("number_mismatch");
      continue;
    }
    // Yakın bağlam alıntıdan önceki bölümdür (başlık/paragraf); yoksa sayfa başlığı TEK modeli adlandırmalı.
    const near = page.slice(Math.max(0, at - WINDOW), at + quote.length);
    const others = entities.filter((e) => e !== entity);
    const titleOnly =
      mentionsModel(entity, source.title) && !others.some((e) => mentionsModel(e, source.title));
    const nearOnly = mentionsModel(entity, near) && !others.some((e) => mentionsModel(e, near));
    if (!mentionsModel(entity, quote) && !nearOnly && !titleOnly) {
      rejected.push("wrong_model");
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
  return { claims, rejected };
}
