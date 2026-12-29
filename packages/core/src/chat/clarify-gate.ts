/**
 * Netlestirme kapisi (sohbet asistani plani F2): modelin turunu kalici yazimdan ONCE politikaya
 * (`clarification/policy.ts`) gore duzeltir. Ek model cagrisi YOK; karar sorgu sinyalleri ve kategori
 * facet profilinden (migration 0129) verilir. Checkpoint'ten sonra uygulanir: devralmada ayni sonuc.
 *
 * Iki mudahale (`CHAT_CLARIFY_POLICY=on`):
 * 1. Model belirgin sorguda soru soruyorsa (kesin urun / marka + oznitelik / amac + oznitelik) soru
 *    bastirilir, deterministik yedek arama (`fallbackTurn`) yapilir.
 * 2. Model yeni bir konuda dogrudan ariyorsa ve politika butce sorusunu degerli buluyorsa, gercek fiyat
 *    yuzdeliklerinden dort secenekli butce sorusu sorulur; cevap normal secenek akisiyla modele gider.
 * `shadow`: tur degismez, yalniz sayisal iz. Metin, sorgu ya da kimlik loglanmaz.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import {
  type CandidateQuestion,
  decideClarification,
  type FacetProfileView,
  type PolicyDecision,
  type QuerySignals,
} from "../clarification/policy.ts";
import { textSignals } from "../clarification/signals.ts";
import { loadLexiconCached } from "../search/lexicon-cache.ts";
import { parseQueryText } from "../search/parse-query.ts";
import type { ClarifyQuestion, ModelTurn, SearchIntent, SuggestedFacet } from "./contract.ts";
import { fallbackTurn, type InterpretRequest } from "./interpreter.ts";

export type ClarifyPolicyMode = "off" | "shadow" | "on";

export function clarifyPolicyMode(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ClarifyPolicyMode {
  const value = env.CHAT_CLARIFY_POLICY?.trim();
  return value === "on" || value === "shadow" ? value : "off";
}

/** Butce sorusunun sabit metinleri (docs/copy.md `chat.budget_*`). */
export const BUDGET_QUESTION_ID = "butce";
export const BUDGET_QUESTION_TITLE = "Bütçen ne kadar?";
export const BUDGET_QUESTION_MESSAGE =
  "Sonuçları senin için daraltmak adına önce bütçeni sorayım; istersen atlayabilirsin.";

/** Model sorusunun mesaji (docs/copy.md `chat.model_question_message`). */
export const MODEL_QUESTION_MESSAGE =
  "Sonuçları daha isabetli göstermem için tek bir şey sorayım; istersen atlayabilirsin.";

/**
 * Model sorusunun ilgisi (0..1). Secenekler esit payli sayilir (model dagilim bilmez); karar
 * entropi x ilgi ile butce/oznitelik sorularina karsi verilir.
 */
export const MODEL_QUESTION_RELEVANCE: Readonly<Record<string, number>> = {
  use_case: 0.85,
  type: 0.75,
  style: 0.55,
  // Karar 0262: hediye / "ne alayim" gibi ihtiyac ifadelerinde alici ve vesile sonucu en cok ayirir.
  recipient: 0.9,
  occasion: 0.8,
};

/** Bilinmeyen (serbest) facet icin ilgi; bilinen bes adin altinda, esigin ustunde. */
const DEFAULT_MODEL_RELEVANCE = 0.6;

/** Modelin onerisini politika adayina cevirir (yoksa bos). */
export function modelQuestionsOf(turn: ModelTurn): CandidateQuestion[] {
  if (turn.action !== "search" || !turn.suggestedQuestion) return [];
  const { facet, question } = turn.suggestedQuestion;
  const n = question.options.length;
  // Karar 0283: model payi/onemi verdiyse (yalniz `CHAT_CLARIFY_V2` semasi) KULLANILIR ama bunlar
  // model tahminidir: tek bir secenek payi tavanlanir, onem 0.95'i asamaz. Yoksa eski varsayim.
  const given = question.options.map((option) => option.share ?? 0);
  const total = given.reduce((sum, value) => sum + value, 0);
  const shares =
    question.options.every((option) => option.share !== undefined) && total > 0
      ? given.map((value) => Math.min(0.8, value / total))
      : Array.from({ length: n }, () => 1 / n);
  return [
    {
      facet,
      source: "intent_model",
      shares,
      relevance: Math.min(
        0.95,
        question.importance ?? MODEL_QUESTION_RELEVANCE[facet] ?? DEFAULT_MODEL_RELEVANCE,
      ),
    },
  ];
}

/** Modelin arama yamasi + kullanici metninden sorgu sinyalleri (saf). */
export function signalsFromTurn(text: string, turn: ModelTurn): QuerySignals {
  const intent = turn.action === "search" ? turn.intent : null;
  const t = textSignals(text);
  const attributeCount =
    (intent?.colors?.length ? 1 : 0) +
    (intent?.size ? 1 : 0) +
    Object.keys((intent?.attributes as Record<string, string> | undefined) ?? {}).length +
    (t.measure && !intent?.size ? 1 : 0);
  return {
    exactProduct: t.modelCode || (Boolean(intent?.brand) && t.seriesNumber),
    brand: Boolean(intent?.brand),
    budget: intent?.priceMax !== undefined || intent?.priceMin !== undefined,
    attributeCount,
    purpose: t.purpose,
    urgency: t.urgency,
    wordCount: t.wordCount,
  };
}

/** Kurusu okunakli TL'ye yuvarlar (2 anlamli basamak). */
export function roundTl(kurus: number): number {
  const tl = Math.max(1, kurus / 100);
  const magnitude = 10 ** Math.max(0, Math.floor(Math.log10(tl)) - 1);
  return Math.round(tl / magnitude) * magnitude;
}

const tlText = (value: number) => `${value.toLocaleString("tr-TR")} TL`;

/** Kategorinin gercek fiyat yuzdeliklerinden dort bantli butce sorusu; bantlar cakisiyorsa yok. */
export function budgetQuestion(profile: FacetProfileView): ClarifyQuestion | null {
  if (profile.priceP25 === null || profile.priceP50 === null || profile.priceP75 === null) {
    return null;
  }
  const a = roundTl(profile.priceP25);
  const b = roundTl(profile.priceP50);
  const c = roundTl(profile.priceP75);
  if (!(a < b && b < c)) return null;
  return {
    id: BUDGET_QUESTION_ID,
    title: BUDGET_QUESTION_TITLE,
    options: [
      { label: `${tlText(a)} altı`, value: `0-${a}` },
      { label: `${tlText(a)} – ${tlText(b)}`, value: `${a}-${b}` },
      { label: `${tlText(b)} – ${tlText(c)}`, value: `${b}-${c}` },
      { label: `${tlText(c)} üstü`, value: `${c}-` },
    ],
    allowCustomAnswer: true,
    skippable: true,
  };
}

export type GateAction =
  | "kept"
  | "suppressed_clarify"
  | "asked_budget"
  | "asked_model"
  | "not_applicable";

export interface GateResult {
  turn: ModelTurn;
  action: GateAction;
  decision: PolicyDecision | null;
}

function isNewTopic(turn: ModelTurn, current: SearchIntent | null): boolean {
  if (turn.action !== "search") return false;
  if (current === null) return true;
  const relation = turn.intent.relation;
  return turn.intent.reset === true || relation === "new_independent";
}

/** Saf karar: modelin turu, istek ve (varsa) kategori profili -> uygulanacak tur. */
export function gateTurn(input: {
  turn: ModelTurn;
  request: InterpretRequest;
  profile: FacetProfileView | null;
  mode: ClarifyPolicyMode;
}): GateResult {
  const { turn, request, profile, mode } = input;
  if (
    mode === "off" ||
    request.input.kind !== "text" ||
    turn.action === "answer" ||
    turn.action === "reply"
  ) {
    return { turn, action: "not_applicable", decision: null };
  }
  const signals = signalsFromTurn(request.input.text, turn);
  const decision = decideClarification({
    signals,
    session: { askedCount: request.clarifyCount, skippedThisTopic: false },
    profile,
    modelQuestions: modelQuestionsOf(turn),
  });
  let next: ModelTurn = turn;
  let action: GateAction = "kept";
  if (
    turn.action === "clarify" &&
    !decision.ask &&
    (decision.reason === "exact_product" || decision.reason === "specific")
  ) {
    const fallback = fallbackTurn(request);
    if (fallback.action === "search") {
      next = fallback;
      action = "suppressed_clarify";
    }
  } else if (
    turn.action === "search" &&
    turn.suggestedQuestion &&
    isNewTopic(turn, request.currentIntent) &&
    decision.ask &&
    decision.question.source === "intent_model"
  ) {
    next = {
      action: "clarify",
      message: MODEL_QUESTION_MESSAGE,
      question: turn.suggestedQuestion.question,
    };
    action = "asked_model";
  } else if (
    isNewTopic(turn, request.currentIntent) &&
    decision.ask &&
    decision.question.facet === "budget" &&
    profile
  ) {
    const question = budgetQuestion(profile);
    if (question) {
      next = { action: "clarify", message: BUDGET_QUESTION_MESSAGE, question };
      action = "asked_budget";
    }
  }
  return { turn: mode === "on" ? next : turn, action, decision };
}

interface RawProfile extends Record<string, unknown> {
  product_count: number;
  price_p10: string | number | null;
  price_p25: string | number | null;
  price_p50: string | number | null;
  price_p75: string | number | null;
  price_p90: string | number | null;
  top_brands: { brand: string; share: number }[];
  brand_fill: number;
  attributes: FacetProfileView["attributes"];
}

const num = (value: string | number | null): number | null =>
  value === null ? null : Number(value);

/** Kategori yolunun (ya da en yakin atasinin) facet profili; yoksa null. Tek kucuk sorgu. */
export async function loadFacetProfile(
  db: Database,
  categoryPath: string | null,
): Promise<FacetProfileView | null> {
  if (!categoryPath) return null;
  const parts = categoryPath.split("/").filter(Boolean);
  const paths = parts.map((_, i) => parts.slice(0, i + 1).join("/")).reverse();
  if (paths.length === 0) return null;
  const result = await db.execute<RawProfile & { path: string }>(sql`
    SELECT c.path, f.product_count, f.price_p10, f.price_p25, f.price_p50, f.price_p75,
           f.price_p90, f.top_brands, f.brand_fill, f.attributes
      FROM category_facet_profile f JOIN category c ON c.id = f.category_id
     WHERE c.path = ANY(${sql.param(paths)}::text[])
  `);
  const byPath = new Map(result.rows.map((row) => [row.path, row]));
  const row = paths.map((path) => byPath.get(path)).find((r) => r !== undefined);
  if (!row) return null;
  return {
    productCount: Number(row.product_count),
    priceP10: num(row.price_p10),
    priceP25: num(row.price_p25),
    priceP50: num(row.price_p50),
    priceP75: num(row.price_p75),
    priceP90: num(row.price_p90),
    topBrands: row.top_brands ?? [],
    brandFill: Number(row.brand_fill),
    attributes: row.attributes ?? {},
  };
}

/** Sayisal iz (metin yok). `CHAT_TIMING_LOG` gibi her zaman tek satir. */
export function clarifyGateLog(
  mode: ClarifyPolicyMode,
  model: ModelTurn,
  result: GateResult,
): string {
  const d = result.decision;
  return `[sohbet] clarify_policy ${JSON.stringify({
    mode,
    model: model.action,
    action: result.action,
    // Plan F2 (C): modelin soru onerisi (yalniz turu; metin yok).
    suggested: model.action === "search" ? (model.suggestedQuestion?.facet ?? null) : null,
    suggested_rejected: model.action === "search" && model.suggestedQuestionRejected === true,
    ask: d?.ask ?? null,
    reason: d && !d.ask ? d.reason : null,
    facet: d?.ask ? d.question.facet : d && !d.ask ? (d.best?.facet ?? null) : null,
    value: d?.ask
      ? Number(d.value.toFixed(3))
      : d && !d.ask && d.best
        ? Number(d.best.value.toFixed(3))
        : null,
    friction: d?.ask
      ? Number(d.friction.toFixed(3))
      : d && !d.ask && d.best
        ? Number(d.best.friction.toFixed(3))
        : null,
  })}`;
}

/**
 * Plan F3 (karar 0252): niyetin kategori profili. Yol, sohbet kapisiyla ayni merkezi sozlukten
 * (karar 0133) niyetin kategori ya da sorgu metninden cozulur; yoksa null. Hata null doner.
 */
export async function loadIntentFacetProfile(
  db: Database,
  intent: SearchIntent,
): Promise<FacetProfileView | null> {
  try {
    const lexicon = await loadLexiconCached(db);
    const text = [intent.category, intent.query].filter(Boolean).join(" ");
    const path = parseQueryText(text, lexicon).filters.category_path;
    return typeof path === "string" && path !== "" ? await loadFacetProfile(db, path) : null;
  } catch {
    return null;
  }
}
