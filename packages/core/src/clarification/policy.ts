/**
 * Netlestirme politikasi (sohbet asistani plani F2, K2). Saf: DB, ag, model yok.
 *
 * Soru: tam aramadan ONCE anlamli bir tercih sorusu sorulmali mi? Karar kategori facet profilinden
 * (migration 0129, gece isi) ve sorgudaki sinyallerden verilir; pahali arama kosmaz.
 *
 *   deger(q)  = H(q) x ilgi(q)          H: soru seceneklerinin dagilim entropisi (bit)
 *   surtunme = taban + w1 x sorulan + w2 x aciliyet + w3 x atlandi
 *   sor       <=> deger(en iyi) - surtunme > esik  VE  ardisik soru < 2  VE  konu atlanmadi
 *
 * Kesinlik (model numarasi, GTIN, tur + marka + ayirt edici oznitelik, kucuk kategori) dogrudan
 * aramaya gider. Butce, marka ya da "goster/listele" TEK BASINA kesinlik degildir: yalniz ilgili
 * facet'in degerini dusurur ya da surtunmeyi artirir. Agirliklar baslangic degeridir; etiketli
 * setle (`eval/policy-set.ts`) kalibre edilir.
 */

export interface FacetProfileView {
  productCount: number;
  priceP10: number | null;
  priceP25: number | null;
  priceP50: number | null;
  priceP75: number | null;
  priceP90: number | null;
  topBrands: readonly { brand: string; share: number }[];
  brandFill: number;
  attributes: Readonly<
    Record<string, { fill: number; values: readonly { value: string; share: number }[] }>
  >;
}

export interface QuerySignals {
  /** Model numarasi / GTIN gibi kesin urun kimligi. */
  exactProduct: boolean;
  /** Sorguda acik marka. */
  brand: boolean;
  /** Sorguda acik butce (fiyat siniri). */
  budget: boolean;
  /** Sorguda acik oznitelik sayisi (renk, beden, kapasite...). */
  attributeCount: number;
  /** Kullanim amaci / stil / alici belirtilmis. */
  purpose: boolean;
  /** "goster", "listele", "hemen" gibi aciliyet sinyali. */
  urgency: boolean;
  /**
   * Sorgudaki anlamli kelime sayisi (plan F2 C-3). Ikiden sonraki her kelime surtunmeyi artirir:
   * "odunsu erkek parfumu" genis "parfum"den belirgindir. Verilmezse etkisiz.
   */
  wordCount?: number;
}

export interface SessionSignals {
  /** Bu konuda ardisik sorulan soru sayisi. */
  askedCount: number;
  /** Kullanici bu konuda "Atla" dedi mi. */
  skippedThisTopic: boolean;
  /** Karar 0283: bu konuda atlanan soru sayisi; her biri surtunmeyi artirir (sert durdurma degil). */
  skippedCount?: number;
}

export type QuestionSource = "facet" | "intent_model" | "director";

export interface CandidateQuestion {
  facet: string;
  source: QuestionSource;
  /** Secenek paylari (toplami ~1); entropi buradan hesaplanir. */
  shares: readonly number[];
  /** Niyetle ilgisi 0..1 (or. genis turde kullanim amaci yuksek). */
  relevance: number;
}

export interface PolicyWeights {
  threshold: number;
  base: number;
  perAsked: number;
  urgency: number;
  skipped: number;
  smallCategory: number;
  maxQuestions: number;
  /** Ikiden sonraki her kelimenin surtunmesi (C-3, taslak setle ayarlandi). */
  perExtraWord: number;
  /** Karar 0283: atlanan her soru icin ek surtunme (yoksa 0.8). */
  perSkip?: number;
}

export const DEFAULT_POLICY_WEIGHTS: PolicyWeights = {
  threshold: 0.35,
  base: 0.4,
  perAsked: 0.5,
  urgency: 0.45,
  skipped: 10,
  smallCategory: 50,
  maxQuestions: 2,
  perExtraWord: 1.0,
};

export type PolicyDecision =
  | {
      ask: false;
      reason:
        | "exact_product"
        | "specific"
        | "small_category"
        | "question_limit"
        | "skipped"
        | "low_value"
        | "no_question";
      best?: { facet: string; value: number; friction: number };
    }
  | { ask: true; question: CandidateQuestion; value: number; friction: number };

/** Shannon entropisi (bit). Paylar normalize edilir; 0 paylar atlanir. */
export function entropy(shares: readonly number[]): number {
  const positive = shares.filter((share) => share > 0);
  const total = positive.reduce((sum, share) => sum + share, 0);
  if (total <= 0) return 0;
  let h = 0;
  for (const share of positive) {
    const p = share / total;
    h -= p * Math.log2(p);
  }
  return h;
}

/** Fiyat yayilimi (p90/p10): genis yayilimda butce sorusu dort bantla ~2 bit kazanir. */
export function priceSpread(profile: FacetProfileView): number | null {
  const low = profile.priceP10;
  const high = profile.priceP90;
  if (low === null || high === null || low <= 0) return null;
  return high / low;
}

/**
 * Profilden facet sorulari (0 model cagrisi). Butce: yayilim >= 4 ise dort esit bant; marka: en sik
 * markalar + "diger"; oznitelik: dolulugu >= 0.6 olan ve en az iki degeri olanlar. Sorguda zaten olan
 * sinyalin facet'i uretilmez (or. butce verilmisse butce sorusu yok).
 */
export function facetQuestions(
  profile: FacetProfileView,
  signals: QuerySignals,
): CandidateQuestion[] {
  const out: CandidateQuestion[] = [];
  const spread = priceSpread(profile);
  if (!signals.budget && spread !== null && spread >= 4) {
    out.push({
      facet: "budget",
      source: "facet",
      shares: [0.25, 0.25, 0.25, 0.25],
      relevance: 0.8,
    });
  }
  if (!signals.brand && profile.brandFill >= 0.5 && profile.topBrands.length >= 3) {
    const named = profile.topBrands.slice(0, 5).map((b) => b.share);
    const other = Math.max(0, profile.brandFill - named.reduce((a, b) => a + b, 0));
    out.push({ facet: "brand", source: "facet", shares: [...named, other], relevance: 0.5 });
  }
  for (const [key, attribute] of Object.entries(profile.attributes)) {
    if (attribute.fill < 0.6 || attribute.values.length < 2) continue;
    const shares = attribute.values.map((v) => v.share);
    const rest = Math.max(0, 1 - shares.reduce((a, b) => a + b, 0));
    out.push({ facet: key, source: "facet", shares: [...shares, rest], relevance: 0.6 });
  }
  return out;
}

/** Ana karar. `modelQuestions`: niyet cagrisinin ayni ciktisinda onerdigi kullanim/stil sorulari. */
export function decideClarification(input: {
  signals: QuerySignals;
  session: SessionSignals;
  profile: FacetProfileView | null;
  modelQuestions?: readonly CandidateQuestion[];
  /**
   * Karar 0283: verilirse aday havuzu TAMAMEN buradan gelir (profil/model ayrimi yapilmaz); ayni
   * puanlama ve esikler uygulanir. Tek karar noktasi (`chat/next-step.ts`) havuzu kendisi kurar.
   */
  candidates?: readonly CandidateQuestion[];
  weights?: PolicyWeights;
}): PolicyDecision {
  const w = input.weights ?? DEFAULT_POLICY_WEIGHTS;
  const { signals, session, profile } = input;
  if (signals.exactProduct) return { ask: false, reason: "exact_product" };
  if (session.skippedThisTopic) return { ask: false, reason: "skipped" };
  if (session.askedCount >= w.maxQuestions) return { ask: false, reason: "question_limit" };
  // Tur + marka + ayirt edici oznitelik ya da amac + en az bir oznitelik: yeterince belirgin.
  const specific =
    (signals.brand && signals.attributeCount >= 1) ||
    (signals.purpose && signals.attributeCount >= 1) ||
    signals.attributeCount >= 2;
  if (specific) return { ask: false, reason: "specific" };
  if (profile && profile.productCount <= w.smallCategory) {
    return { ask: false, reason: "small_category" };
  }

  const candidates = input.candidates ?? [
    ...(profile ? facetQuestions(profile, signals) : []),
    ...(input.modelQuestions ?? []).filter((q) => !(signals.purpose && q.facet === "use_case")),
  ];
  if (candidates.length === 0) return { ask: false, reason: "no_question" };

  let best: { question: CandidateQuestion; value: number } | null = null;
  for (const question of candidates) {
    const value = entropy(question.shares) * Math.max(0, Math.min(1, question.relevance));
    if (!best || value > best.value) best = { question, value };
  }
  if (!best) return { ask: false, reason: "no_question" };

  // Butce ya da marka verilmisse sorgu kismen belirgin: tabani biraz artirir ama sormayi engellemez.
  const partial =
    (signals.budget ? 0.15 : 0) + (signals.brand ? 0.15 : 0) + (signals.purpose ? 0.3 : 0);
  const friction =
    w.base +
    partial +
    w.perAsked * session.askedCount +
    (signals.urgency ? w.urgency : 0) +
    w.perExtraWord * Math.max(0, (signals.wordCount ?? 0) - 2) +
    (session.skippedThisTopic ? w.skipped : 0) +
    (w.perSkip ?? 0.8) * (session.skippedCount ?? 0);
  const summary = { facet: best.question.facet, value: best.value, friction };
  if (best.value - friction <= w.threshold)
    return { ask: false, reason: "low_value", best: summary };
  return { ask: true, question: best.question, value: best.value, friction };
}
