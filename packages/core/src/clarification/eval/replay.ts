/**
 * Cok turlu senaryo yeniden oynatma (karar 0283, asama 0). Model cagrisi YOK: senaryodaki model
 * ciktilari sabit; karar fonksiyonu disaridan verilir, boylece bugunku kapi (taban) ve ileride
 * yeni motor AYNI olcutlerle karsilastirilir. Etiketler yapay zeka taslagidir.
 */
import { gateTurn } from "../../chat/clarify-gate.ts";
import type { SearchIntent } from "../../chat/contract.ts";
import {
  type ClarifyQuestion,
  type ModelTurn,
  SUGGESTED_FACETS,
  type SuggestedFacet,
} from "../../chat/contract.ts";
import { mergeSearchIntent } from "../../chat/intent.ts";
import type { InterpretRequest, TranscriptMessage } from "../../chat/interpreter.ts";
import type { FacetProfileView } from "../policy.ts";
import {
  canonicalFacet,
  type Scenario,
  type ScenarioModel,
  type ScenarioTurn,
} from "./multi-turn-set.ts";

export interface ReplayContext {
  turn: ScenarioTurn;
  model: ModelTurn;
  request: InterpretRequest;
  /** Bu konuda daha once SORULAN facet'ler (kanonik). */
  askedFacets: readonly string[];
}

/** Karar: bu turda sorulan facet (kanonik) ya da `null` (arama). */
export type Decide = (ctx: ReplayContext) => string | null;

export const REPLAY_PROFILE: FacetProfileView = {
  productCount: 50_000,
  priceP10: 30_000,
  priceP25: 120_000,
  priceP50: 450_000,
  priceP75: 1_480_000,
  priceP90: 3_500_000,
  topBrands: [],
  brandFill: 0,
  attributes: {},
};

const questionOf = (model: ScenarioModel): ClarifyQuestion | null =>
  model.question
    ? {
        id: model.question.facet,
        title: "?",
        options: model.question.options.map((label) => ({ label, value: label })),
        allowCustomAnswer: true,
        skippable: true,
      }
    : null;

export function modelTurnOf(model: ScenarioModel, text: string): ModelTurn {
  const question = questionOf(model);
  if (model.action === "clarify" && question) {
    return { action: "clarify", message: "Soru.", question };
  }
  const intent = model.intent;
  const facet = model.question?.facet;
  const suggested =
    question && facet && (SUGGESTED_FACETS as readonly string[]).includes(facet)
      ? { facet: facet as SuggestedFacet, question }
      : null;
  return {
    action: "search",
    message: "Arıyorum.",
    intent: {
      reset: model.relation === "new_independent" || !model.relation,
      clear: false,
      remove: [],
      query: intent?.query ?? text,
      relation: model.relation ?? "new_independent",
      ...(intent?.brand ? { brand: intent.brand } : {}),
      ...(intent?.priceMax ? { priceMax: intent.priceMax } : {}),
      ...(intent?.attributes ? { attributes: intent.attributes } : {}),
    },
    ...(suggested ? { suggestedQuestion: suggested } : {}),
  };
}

/** Bugunku davranis: yorumlayici sinirlari + netlestirme kapisi (`CHAT_CLARIFY_POLICY=on`). */
export const baselineDecide: Decide = ({ model, request }) => {
  // Yorumlayicinin sert sinirlari: art arda 2 soru ya da atlama sonrasi model sorusu arama olur.
  const limited = request.clarifyCount >= 2 || request.input.kind === "skip";
  const gated = gateTurn({ turn: model, request, profile: REPLAY_PROFILE, mode: "on" });
  if (gated.turn.action !== "clarify" || limited) return null;
  return canonicalFacet(gated.turn.question.id);
};

export interface TurnResult {
  scenario: string;
  index: number;
  expected: string | null;
  actual: string | null;
  kind: "ok" | "unnecessary" | "missed" | "wrong_facet" | "repeat";
}

export function replay(scenarios: readonly Scenario[], decide: Decide): TurnResult[] {
  const out: TurnResult[] = [];
  for (const scenario of scenarios) {
    const askedFacets: string[] = [];
    let trailing = 0;
    let current: SearchIntent | null = null;
    const messages: TranscriptMessage[] = [];
    scenario.turns.forEach((turn, index) => {
      const text =
        turn.user.kind === "text"
          ? turn.user.text
          : turn.user.kind === "option"
            ? turn.user.label
            : "(atla)";
      const model = modelTurnOf(turn.model, text);
      if (
        model.action === "search" &&
        (model.intent.reset || model.intent.relation === "new_independent")
      ) {
        askedFacets.length = 0;
        trailing = 0;
      }
      const input: InterpretRequest["input"] =
        turn.user.kind === "skip"
          ? { kind: "skip", questionId: null }
          : turn.user.kind === "option" || turn.user.kind === "delegate"
            ? { kind: "option", questionId: turn.user.facet, value: text, label: text }
            : { kind: "text", text };
      messages.push({ role: "user", kind: input.kind, text });
      const request: InterpretRequest = {
        messages: [...messages],
        currentIntent: current,
        pendingQuestion: null,
        clarifyCount: trailing,
        input,
      };
      const actual = decide({ turn, model, request, askedFacets: [...askedFacets] });
      const expected = turn.expect.ask === null ? null : canonicalFacet(turn.expect.ask);
      let kind: TurnResult["kind"] = "ok";
      if (actual !== null && actual === askedFacets.at(-1) && askedFacets.includes(actual))
        kind = "repeat";
      else if (actual !== null && askedFacets.includes(actual)) kind = "repeat";
      else if (actual !== null && expected === null) kind = "unnecessary";
      else if (actual === null && expected !== null) kind = "missed";
      else if (actual !== null && expected !== null && actual !== expected) kind = "wrong_facet";
      out.push({ scenario: scenario.id, index, expected, actual, kind });
      if (model.action === "search") current = mergeSearchIntent(current, model.intent);
      if (actual) {
        askedFacets.push(actual);
        trailing += 1;
        messages.push({ role: "assistant", kind: "clarify", text: actual });
      } else {
        trailing = 0;
        messages.push({ role: "assistant", kind: "search", text: "ok" });
      }
    });
  }
  return out;
}

export function summarize(results: readonly TurnResult[]) {
  const count = (k: TurnResult["kind"]) => results.filter((r) => r.kind === k).length;
  const total = results.length;
  return {
    total,
    ok: count("ok"),
    unnecessary: count("unnecessary"),
    missed: count("missed"),
    wrongFacet: count("wrong_facet"),
    repeat: count("repeat"),
  };
}
