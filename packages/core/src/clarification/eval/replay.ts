/**
 * Cok turlu senaryo yeniden oynatma (karar 0283, asama 0). Model cagrisi YOK: senaryodaki model
 * ciktilari sabit; karar fonksiyonu disaridan verilir, boylece bugunku kapi (taban) ve ileride
 * yeni motor AYNI olcutlerle karsilastirilir. Etiketler yapay zeka taslagidir.
 */
import { gateTurn } from "../../chat/clarify-gate.ts";
import type { SearchIntent } from "../../chat/contract.ts";
import { type ClarifyQuestion, type ModelTurn, SUGGESTED_FACETS } from "../../chat/contract.ts";
import { mergeSearchIntent } from "../../chat/intent.ts";
import type { InterpretRequest, TranscriptMessage } from "../../chat/interpreter.ts";
import { decideNextStep } from "../../chat/next-step.ts";
import { buildLedger, type LedgerEvent } from "../ledger.ts";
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
  /** Konusmadan turetilen tercih defteri olaylari (bu turun kullanici cevabi dahil). */
  events: readonly LedgerEvent[];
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
        facet: model.question.facet,
        ...(model.question.importance === undefined
          ? {}
          : { importance: model.question.importance }),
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
  const suggested = question && facet ? { facet, question } : null;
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
export const baselineDecide: Decide = ({ model: raw, request }) => {
  // Bugunku kapi yalniz bes bilinen facet adini kabul eder (sozlesme v2 oncesi davranis).
  const model: ModelTurn =
    raw.action === "search" &&
    raw.suggestedQuestion &&
    !(SUGGESTED_FACETS as readonly string[]).includes(raw.suggestedQuestion.facet)
      ? { ...raw, suggestedQuestion: undefined }
      : raw;
  // Yorumlayicinin sert sinirlari: art arda 2 soru ya da atlama sonrasi model sorusu arama olur.
  const limited = request.clarifyCount >= 2 || request.input.kind === "skip";
  const gated = gateTurn({ turn: model, request, profile: REPLAY_PROFILE, mode: "on" });
  if (gated.turn.action !== "clarify" || limited) return null;
  return canonicalFacet(gated.turn.question.id);
};

/** Yeni tek karar noktasi (karar 0283). Yorumlayici sinirlari ayni sekilde once uygulanir. */
export const v2Decide: Decide = ({ model: raw, request, events }) => {
  const limited = request.clarifyCount >= 2 || request.input.kind === "skip";
  const model: ModelTurn =
    raw.action === "clarify" && limited
      ? {
          action: "search",
          message: "Arıyorum.",
          intent: {
            reset: false,
            clear: false,
            remove: [],
            query: request.currentIntent?.query ?? "",
          },
        }
      : raw;
  const step = decideNextStep({
    turn: model,
    request,
    profile: REPLAY_PROFILE,
    ledger: buildLedger(events),
  });
  return step.ask ? canonicalFacet(step.facet) : null;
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
    const events: LedgerEvent[] = [];
    const askedSets: Record<string, string[][]> = {};
    let trailing = 0;
    let current: SearchIntent | null = null;
    const messages: TranscriptMessage[] = [];
    scenario.turns.forEach((turn, index) => {
      const text =
        turn.user.kind === "text"
          ? turn.user.text
          : turn.user.kind === "option"
            ? turn.user.label
            : turn.user.kind === "delegate"
              ? "Fark etmez"
              : "(atla)";
      const model = modelTurnOf(turn.model, text);
      if (
        model.action === "search" &&
        (model.intent.reset || model.intent.relation === "new_independent")
      ) {
        askedFacets.length = 0;
        for (const key of Object.keys(askedSets)) delete askedSets[key];
        trailing = 0;
      }
      const input: InterpretRequest["input"] =
        turn.user.kind === "skip"
          ? { kind: "skip", questionId: null }
          : turn.user.kind === "option" || turn.user.kind === "delegate"
            ? { kind: "option", questionId: turn.user.facet, value: text, label: text }
            : { kind: "text", text };
      messages.push({ role: "user", kind: input.kind, text });
      events.push({
        type: "answer",
        kind: turn.user.kind === "skip" ? "skip" : turn.user.kind === "text" ? "text" : "option",
        text: turn.user.kind === "skip" ? "" : text,
      });
      const request: InterpretRequest = {
        messages: [...messages],
        currentIntent: current,
        pendingQuestion: null,
        clarifyCount: trailing,
        input,
      };
      const actual = decide({
        turn,
        model,
        request,
        askedFacets: [...askedFacets],
        events: [...events],
      });
      const expected = turn.expect.ask === null ? null : canonicalFacet(turn.expect.ask);
      const accepted = new Set((turn.expect.alt ?? []).map(canonicalFacet));
      let kind: TurnResult["kind"] = "ok";
      const currentOptions =
        turn.model.question && canonicalFacet(turn.model.question.facet) === actual
          ? turn.model.question.options
          : [];
      // Gercek tekrar: ayni facet, ayni (ortusen) secenekler. Daha derin asama tekrar degildir.
      const sameQuestion = (askedSets[actual ?? ""] ?? []).some(
        (set) =>
          set.length === 0 ||
          currentOptions.length === 0 ||
          set.filter((label) => currentOptions.includes(label)).length /
            Math.min(set.length, currentOptions.length) >=
            0.5,
      );
      if (actual !== null && askedFacets.includes(actual) && sameQuestion) kind = "repeat";
      else if (actual !== null && accepted.has(actual)) kind = "ok";
      else if (actual !== null && expected === null) kind = "unnecessary";
      else if (actual === null && expected !== null) kind = "missed";
      else if (actual !== null && expected !== null && actual !== expected) kind = "wrong_facet";
      out.push({ scenario: scenario.id, index, expected, actual, kind });
      if (model.action === "search") current = mergeSearchIntent(current, model.intent);
      if (model.action === "search" && model.intent.relation === "new_independent") {
        events.push({ type: "topic_reset" });
      }
      if (actual) {
        const asked =
          turn.model.question && canonicalFacet(turn.model.question.facet) === actual
            ? turn.model.question.options
            : [];
        events.push({ type: "asked", facet: actual, options: asked });
        askedSets[actual] = [...(askedSets[actual] ?? []), [...asked]];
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
