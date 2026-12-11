/** Sohbet turu ile araştırma yönlendiricisi arasındaki saf dönüşümler (karar 0275). */
import { isResearchable } from "../research/engine.ts";
import type { Directive, ResearchContext } from "../research/types.ts";
import {
  CHAT_LIMITS,
  type ClarifyQuestion,
  type ModelTurn,
  parseClarifyQuestion,
  type SearchIntent,
  type SearchIntentPatch,
} from "./contract.ts";
import type { InterpretRequest } from "./interpreter.ts";

const CONTEXT_MESSAGES = 14;

/** Yönlendiriciye giden bağlam: son mesaj ayrıca verilir; ad ve kimlik yoktur. */
export function researchContext(
  request: InterpretRequest,
  intent: SearchIntent | null,
  products: readonly string[] = [],
  /** Karar 0283: kullanici secimi yapay zekaya birakti; yonlendirici bu konuda soru sormaz. */
  delegated = false,
): ResearchContext {
  const shown = products.slice(0, 6);
  return {
    // Kişisel veri süzgecine takılan eski kullanıcı mesajı bağlama girmez.
    messages: request.messages
      .slice(0, -1)
      .slice(-CONTEXT_MESSAGES)
      .map((m) => ({
        role: m.role,
        text: m.imageSummary ? `${m.text} [görsel: ${m.imageSummary}]` : m.text,
      }))
      .filter((m) => m.role !== "user" || isResearchable(m.text)),
    ...(intent
      ? {
          known: {
            category: intent.category,
            brands: intent.brand ? [intent.brand] : [],
            budgetMin: intent.priceMin,
            budgetMax: intent.priceMax,
            requirements: Object.values(intent.attributes),
          },
        }
      : {}),
    ...(shown.length > 0 ? { shown } : {}),
    asked: request.clarifyCount,
    skipped: request.input.kind === "skip" || delegated,
  };
}

/** Seçenek verildiyse tıklanabilir soru kartı; verilmediyse açık uçlu soru (`null`). */
export function researchQuestionCard(directive: Directive): ClarifyQuestion | null {
  return parseClarifyQuestion({
    id: "arastirma",
    title: directive.clarify.slice(0, CHAT_LIMITS.questionTitle),
    options: directive.options.map((label) => ({
      label: label.slice(0, CHAT_LIMITS.optionLabel),
      value: label.slice(0, CHAT_LIMITS.optionValue),
    })),
  });
}

/** Araştırma turunun arama niyeti: yorumlanan yama korunur, bilinen koşullar eklenir. */
export function researchSearchPatch(turn: ModelTurn, directive: Directive): SearchIntentPatch {
  const base: SearchIntentPatch =
    turn.action === "search"
      ? turn.intent
      : {
          reset: false,
          clear: false,
          remove: [],
          query: (directive.constraints.category ?? directive.question).slice(
            0,
            CHAT_LIMITS.queryChars,
          ),
        };
  const { budgetMax, category } = directive.constraints;
  return {
    ...base,
    ...(budgetMax && base.priceMax === undefined ? { priceMax: budgetMax } : {}),
    ...(category && base.category === undefined ? { category } : {}),
  };
}
