/**
 * Tek karar noktasi (karar 0283). Yorumlayicinin sorusu, modelin onerdigi soru, katalog sorusu ve
 * (arastirma acik kullanicida) yonlendiricinin sorusu AYNI aday havuzuna girer; bir soru sorulur
 * ya da sorulmaz. Yeni model cagrisi yoktur; kategori adi, sabit soru tablosu, sabit siralama yoktur.
 *
 * Puanlama `decideClarification` ile aynidir (entropi x ilgi - surtunme); ek olarak:
 * - tercih defteri: cevaplanmis / atlanmis / devredilmis ya da niyette zaten olan facet'ler elenir;
 * - kapsam daraltan soru ("type") varsa, kapsama bagli fiyat bandi sorusunun ilgisi yarilanir;
 * - atlanan her soru surtunmeyi artirir, kullanici karari yapay zekaya biraktiysa soru sorulmaz.
 */

import { canonicalFacet } from "../clarification/facets.ts";
import {
  emptyLedger,
  hasDelegated,
  isRepeatQuestion,
  type Ledger,
} from "../clarification/ledger.ts";
import { budgetTrust, isSaneBudgetQuestion } from "../clarification/options.ts";
import {
  type CandidateQuestion,
  decideClarification,
  type FacetProfileView,
  facetQuestions,
  type PolicyDecision,
  type QuerySignals,
} from "../clarification/policy.ts";
import { textSignals } from "../clarification/signals.ts";
import { budgetQuestion } from "./clarify-gate.ts";
import { type ClarifyV2Mode, clarifyV2Mode } from "./clarify-v2-flag.ts";
import {
  CARRY_FILTERS_VALUE,
  type ClarifyQuestion,
  FRESH_SEARCH_VALUE,
  type ModelTurn,
  type SearchIntent,
} from "./contract.ts";
import { mergeSearchIntent } from "./intent.ts";
import { fallbackTurn, type InterpretRequest } from "./interpreter.ts";

export { type ClarifyV2Mode, clarifyV2Mode };

/** Kullanici amac/ihtiyac bildiren facet'ler: bunlardan biri cevaplandiysa sorgu "amacli" sayilir. */
const PURPOSE_FACETS = ["use_case", "style", "recipient", "occasion"] as const;

/** Yonlendiricinin (karar 0275) sorusu: mesaj + (varsa) secenekli kart; kartsiz = acik uclu. */
export interface DirectorAsk {
  message: string;
  question: ClarifyQuestion | null;
}

export interface NextStepInput {
  turn: ModelTurn;
  request: InterpretRequest;
  profile: FacetProfileView | null;
  ledger: Ledger;
  director?: DirectorAsk | null;
  /** Karar 0336: fotografli istek; aranabiliyorsa soru aramayi engellemez. */
  imageTurn?: boolean;
}

export type NextStep =
  | {
      ask: true;
      source: "intent_model" | "facet" | "director";
      facet: string;
      /** Sorulacak tur (`director` kaynakli ise yonlendiricinin kendi sorusu kullanilir). */
      turn: ModelTurn;
      value: number;
      friction: number;
    }
  | {
      ask: false;
      reason: Extract<PolicyDecision, { ask: false }>["reason"] | StepReason;
      /** Soru yoksa surdurulecek tur (model clarify dediyse yedek aramaya cevrilmis olabilir). */
      turn: ModelTurn;
      best?: { facet: string; value: number; friction: number };
    };

type StepReason =
  | "image_search"
  | "passthrough"
  | "skipped"
  | "delegated"
  | "known_facet"
  | "no_candidate"
  | "not_applicable";

const RELATION_VALUES: readonly string[] = [CARRY_FILTERS_VALUE, FRESH_SEARCH_VALUE];

const facetOf = (question: ClarifyQuestion): string =>
  canonicalFacet(question.facet ?? question.id);

/** Modelin/yonlendiricinin sorusunun secenek paylari: model tahmini varsa sinirlanir, yoksa esit. */
function sharesOf(question: ClarifyQuestion | null): number[] {
  if (!question || question.options.length === 0) return [0.5, 0.25, 0.25];
  const n = question.options.length;
  const given = question.options.map((option) => option.share ?? 0);
  const total = given.reduce((sum, value) => sum + value, 0);
  return question.options.every((option) => option.share !== undefined) && total > 0
    ? given.map((value) => Math.min(0.8, value / total))
    : Array.from({ length: n }, () => 1 / n);
}

/** Birlestirilmis niyetten sorgu sinyalleri: onceki turlarda soylenenler de "belirgin"i etkiler. */
export function signalsFromIntent(
  text: string,
  intent: SearchIntent | null,
  ledger: Ledger,
  typed: string = text,
): QuerySignals {
  const t = textSignals([intent?.query, text].filter(Boolean).join(" "));
  const purposeKeys = new Set<string>(PURPOSE_FACETS);
  // Amac/stil gibi anahtarlar "oznitelik" degil amactir: iki kez sayilmaz.
  const attributeKeys = Object.keys(intent?.attributes ?? {}).filter(
    (key) => !purposeKeys.has(canonicalFacet(key)),
  );
  // Amac sinyali yalniz metinden/niyetten gelir; deftere islenen cevaplar aday havuzundan zaten
  // elenir ve tamamlayici ihtiyac sorularina (alici sonra vesile) ikinci kez surtunme eklemez.
  const purpose =
    t.purpose ||
    PURPOSE_FACETS.some((facet) =>
      Object.keys(intent?.attributes ?? {}).some((key) => canonicalFacet(key) === facet),
    );
  return {
    exactProduct: t.modelCode || (Boolean(intent?.brand) && t.seriesNumber),
    brand: Boolean(intent?.brand),
    budget: intent?.priceMax != null || intent?.priceMin != null,
    attributeCount:
      (intent?.colors.length ? 1 : 0) +
      (intent?.size ? 1 : 0) +
      attributeKeys.length +
      (t.measure && !intent?.size ? 1 : 0),
    purpose,
    urgency: t.urgency,
    // Kelime sayisi KULLANICININ yazdigi metinden: secenek cevaplariyla buyuyen birlesik sorgu
    // ("kucuk mutfak aletleri") ikinci asama sorularina yanlis surtunme eklemesin.
    wordCount: textSignals(typed).wordCount,
  };
}

const inputText = (request: InterpretRequest): string => {
  const { input } = request;
  return input.kind === "text" ? input.text : input.kind === "option" ? input.label : "";
};

/** Katalog profilinden sorulabilecek kart (butce/marka/oznitelik); yoksa `null`. */
export function catalogQuestionCard(
  profile: FacetProfileView,
  facet: string,
): ClarifyQuestion | null {
  if (facet === "budget") {
    const card = budgetQuestion(profile);
    return card ? { ...card, facet: "budget", mode: "single" } : null;
  }
  if (facet === "brand") {
    const brands = profile.topBrands.slice(0, 5);
    if (brands.length < 2) return null;
    return {
      id: "marka",
      title: "Hangi marka?",
      options: brands.map((b) => ({ label: b.brand, value: b.brand.toLowerCase().slice(0, 60) })),
      allowCustomAnswer: true,
      skippable: true,
      facet: "brand",
      mode: "single",
    };
  }
  const attribute = profile.attributes[facet];
  if (!attribute || attribute.values.length < 2) return null;
  return {
    id: facet.slice(0, 40),
    title: facet,
    options: attribute.values.slice(0, 6).map((v) => ({ label: v.value, value: v.value })),
    allowCustomAnswer: true,
    skippable: true,
    facet,
    mode: "single",
  };
}

/** Soru sorulmadi: kullanici anlasildi, yedek yolun "anlayamadim" metni gosterilmez (karar 0283). */
export const SUPPRESSED_QUESTION_MESSAGE =
  "Aramaya başlıyorum. İstersen sonuçları birlikte daraltabiliriz.";

function suppressedQuestionTurn(request: InterpretRequest): ModelTurn {
  const turn = fallbackTurn(request);
  return turn.action === "search" ? { ...turn, message: SUPPRESSED_QUESTION_MESSAGE } : turn;
}

/** Modelin bu turdaki sorusu (clarify turu ya da oneri) ve onun kaynagi. */
function modelQuestion(turn: ModelTurn): ClarifyQuestion | null {
  if (turn.action === "clarify") return turn.question;
  if (turn.action === "search") return turn.suggestedQuestion?.question ?? null;
  return null;
}

export function decideNextStep(input: NextStepInput): NextStep {
  const { turn, request, profile, director } = input;
  const keep = (reason: StepReason): NextStep => ({ ask: false, reason, turn });
  if (turn.action === "answer" || turn.action === "reply") return keep("not_applicable");
  // Karar 0335: "Atla" turunda hicbir soru sorulmaz; model ne derse desin arama surer.
  if (request.input.kind === "skip") {
    const fallback = turn.action === "clarify" ? suppressedQuestionTurn(request) : turn;
    return { ask: false, reason: "skipped", turn: fallback };
  }
  // Karar 0336: fotografta urun secilebildiyse (model `search` dedi) once urunler gosterilir.
  if (input.imageTurn && turn.action === "search") return keep("image_search");
  // Iliski sorusu (karar 0199) ve gorsel netlestirmesi bu motorun disindadir: oldugu gibi gecer.
  if (
    turn.action === "clarify" &&
    (turn.question.options.some((option) => RELATION_VALUES.includes(option.value)) ||
      request.image != null ||
      turn.imageSummary !== undefined)
  ) {
    return keep("passthrough");
  }

  const newTopic =
    turn.action === "search" &&
    (turn.intent.reset === true || turn.intent.relation === "new_independent");
  const ledger = newTopic ? emptyLedger() : input.ledger;
  if (hasDelegated(ledger)) {
    const fallback = turn.action === "clarify" ? suppressedQuestionTurn(request) : turn;
    return {
      ask: false,
      reason: "delegated",
      turn: fallback.action === "search" ? fallback : turn,
    };
  }

  const understood =
    turn.action === "search"
      ? mergeSearchIntent(newTopic ? null : request.currentIntent, turn.intent)
      : request.currentIntent;
  const typed =
    [...request.messages].reverse().find((m) => m.role === "user" && m.kind === "text")?.text ??
    inputText(request);
  const signals = signalsFromIntent(inputText(request), understood, ledger, typed);
  const askedCount = newTopic ? 0 : request.clarifyCount;

  const pool: CandidateQuestion[] = [];
  const cards = new Map<string, ClarifyQuestion | null>();
  const add = (candidate: CandidateQuestion, card: ClarifyQuestion | null) => {
    const facet = canonicalFacet(candidate.facet);
    // Karti olusturulamayan katalog sorusu sorulamaz; yalniz yonlendirici acik uclu soru sorabilir.
    if (card === null && candidate.source !== "director") return;
    // Karar 0283: butce soruları dogrulanir. Modelin bandi makul degilse sorulmaz; katalog bandi
    // yalniz profil guvenilirse (ve model gecerli bir butce sorusu vermediyse) sorulur.
    if (facet === "budget" && card !== null) {
      if (candidate.source === "facet") {
        if (!profile || !budgetTrust(profile).trusted) return;
        if (pool.some((c) => c.facet === "budget" && c.source !== "facet")) return;
      } else if (!isSaneBudgetQuestion(card)) {
        return;
      }
    }
    if (
      isRepeatQuestion(
        ledger,
        understood,
        facet,
        (card?.options ?? []).map((option) => option.label),
      )
    ) {
      return;
    }
    const existing = pool.findIndex((c) => canonicalFacet(c.facet) === facet);
    const value = (c: CandidateQuestion) => c.relevance;
    // Gecerli bir model butce sorusu, katalog bandinin yerini alir (puan karsilastirmasi olmadan).
    const replacesCatalogBudget =
      facet === "budget" && candidate.source !== "facet" && pool[existing]?.source === "facet";
    if (
      existing >= 0 &&
      !replacesCatalogBudget &&
      value(pool[existing] as CandidateQuestion) >= value(candidate)
    ) {
      return;
    }
    if (existing >= 0) pool.splice(existing, 1);
    pool.push({ ...candidate, facet });
    cards.set(`${candidate.source}:${facet}`, card);
  };

  const model = modelQuestion(turn);
  if (model) {
    add(
      {
        facet: facetOf(model),
        source: "intent_model",
        shares: sharesOf(model),
        // Model acikca netlestirme istediyse (clarify turu) ilgi yuksek; oneri ise onem tahmini.
        relevance: Math.min(0.95, model.importance ?? (turn.action === "clarify" ? 0.85 : 0.7)),
      },
      model,
    );
  }
  if (director) {
    add(
      {
        facet: director.question ? facetOf(director.question) : "open",
        source: "director",
        shares: sharesOf(director.question),
        relevance: 0.9,
      },
      director.question,
    );
  }
  if (profile) {
    for (const candidate of facetQuestions(profile, signals)) {
      add(candidate, catalogQuestionCard(profile, candidate.facet));
    }
  }

  // Katalogdan turetilen fiyat bandi, baglama duyarli bir soru (model/yonlendirici) varken ikinci
  // planda kalir: bantlar genis kapsamin yuzdeliklerinden gelir, ihtiyac/tur belli olmadan anlamsizdir.
  const contextual = pool.some((c) => c.source !== "facet");
  const scoped = pool.map((c) =>
    contextual && c.source === "facet" && c.facet === "budget"
      ? { ...c, relevance: c.relevance * 0.5 }
      : c,
  );

  // Model kendisi clarify dediyse (tam metni okuyup "bilgi yetersiz" yargisi verdi) kelime sayisi
  // vekil olcusu surtunme sayilmaz: bes kelimelik belirsiz bir cumle ("... icin bir seyler lazim")
  // ayrintili degildir. Oneri (search + suggestion) turlarinda eski siki davranis aynen kalir:
  // model aramayi yeterli bulduysa motor soru sormaya zorlanmaz (gercek model olcumu, karar 0283).
  const policySignals: QuerySignals =
    turn.action === "clarify" ? { ...signals, wordCount: undefined } : signals;
  const decision = decideClarification({
    signals: policySignals,
    session: {
      askedCount,
      skippedThisTopic: false,
      skippedCount: ledger.skipped.length,
    },
    profile,
    candidates: scoped,
  });

  if (!decision.ask) {
    // Model soru istemisti ama motor sormuyor (cevaplanmis, belirgin, dusuk deger): arama yapilir.
    const fallback = turn.action === "clarify" ? suppressedQuestionTurn(request) : turn;
    return {
      ask: false,
      reason: decision.reason,
      turn: fallback.action === "search" ? fallback : turn,
      ...(decision.best ? { best: decision.best } : {}),
    };
  }

  const chosen = decision.question;
  const card = cards.get(`${chosen.source}:${chosen.facet}`) ?? null;
  // Sablon metin yok: model clarify dediyse onun mesaji; degilse sorunun basligi (arayuz mesaj
  // basliga esitse basligi tekrar gostermez). Kartsiz tek kaynak yonlendiricidir (acik uclu soru).
  const question =
    card ??
    ({
      id: chosen.facet.slice(0, 40),
      title: director?.message ?? "",
      options: [],
      allowCustomAnswer: true,
      skippable: true,
      mode: "open",
    } satisfies ClarifyQuestion);
  const asked: ModelTurn = {
    action: "clarify",
    message: turn.action === "clarify" ? turn.message : question.title,
    question,
  };
  return {
    ask: true,
    source: chosen.source === "facet" ? "facet" : chosen.source,
    facet: chosen.facet,
    turn: asked,
    value: decision.value,
    friction: decision.friction,
  };
}

/**
 * Karar 0308: rehber acikken soru ARAMAYI ENGELLEMEZ. Motor soru sormaya karar verdiyse ama arama yapilabilir
 * ve modelin sorusu kritik degilse (`importance` < 0,9), tur arama olarak surer; soru yaninda bekleyen
 * (zorunlu olmayan) kart olarak kalir. Gorselli turda bu yalniz modelin KENDI turu aramaysa gecerlidir
 * (karar 0335). Modelin gorsel icin sorusu, secenek/atla cevabi, yonlendirici sorusu, seceneksiz soru ve
 * modelin "kritik" dedigi soru ESKI gibi engelleyicidir.
 */
export interface SoftAsk {
  turn: ModelTurn;
  question: ClarifyQuestion;
}

export function softAsk(
  step: NextStep,
  turn: ModelTurn,
  request: InterpretRequest,
): SoftAsk | null {
  if (!step.ask || step.source === "director" || step.turn.action !== "clarify") return null;
  const question = step.turn.question;
  if ((question.importance ?? 0) >= 0.9 || question.options.length === 0) return null;
  if (request.input.kind !== "text") return null;
  if (request.image != null && turn.action !== "search") return null;
  const base = turn.action === "search" ? turn : suppressedQuestionTurn(request);
  if (base.action !== "search") return null;
  const query = base.intent.query ?? request.currentIntent?.query ?? "";
  if (query.trim().length < 3) return null;
  return {
    turn: {
      ...base,
      message: turn.action === "search" ? base.message : SUPPRESSED_QUESTION_MESSAGE,
    },
    question,
  };
}

/** Sayisal iz (metin yok): `CHAT_TIMING_LOG` gibi tek satir. */
export function nextStepLog(mode: ClarifyV2Mode, model: ModelTurn, step: NextStep): string {
  return `[sohbet] clarify_v2 ${JSON.stringify({
    mode,
    model: model.action,
    ask: step.ask,
    source: step.ask ? step.source : null,
    facet: step.ask ? step.facet : (step.best?.facet ?? null),
    reason: step.ask ? null : step.reason,
    value: step.ask
      ? Number(step.value.toFixed(3))
      : step.best
        ? Number(step.best.value.toFixed(3))
        : null,
    friction: step.ask
      ? Number(step.friction.toFixed(3))
      : step.best
        ? Number(step.best.friction.toFixed(3))
        : null,
  })}`;
}
