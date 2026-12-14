/**
 * Tür etiketli iddiaların doğrulanması ve cevabın kurulması (karar 0307). SAF: DB/ağ/model yok.
 *
 * Her iddia bağımsız doğrulanır; geçersiz bir iddia yalnız kendisini düşürür. Hesaplanan iddiaların metnini
 * sunucu yazar. `validateAdvisor` yardımcıları buraya ENJEKTE edilir (`ClaimHelpers`): bu dosya `validate.ts`'e
 * bağımlı değildir, döngüsel import yoktur.
 */
import { cleanText } from "../contract.ts";
import {
  ADVISOR_REASON_COMPOSED_MAX,
  type AdvisorClaimView,
  CLAIM_KINDS,
  CLAIM_LABELS,
  CLAIM_TEXT_MAX,
  CLAIMS_PER_PICK,
  type ClaimKind,
  COMPUTE_OPS,
  type ComputeOp,
  HEDGE_RE,
  SELLER_CLAIM_RE,
  SOFT_RISKS,
} from "./claims-contract.ts";
import type { EvidenceContext, ProductEvidence } from "./evidence.ts";

export interface ClaimRef {
  item?: string;
  ref: string;
  quote: string;
}

export interface ClaimHelpers {
  fold(text: string): string;
  numbersIn(text: string): string[];
  riskTerms(text: string): string[];
  /** Kanıt gerektirmeyen metin denetimi (yasak sözcük, büyük harf, iç kimlik, bağlantı); sorun yoksa `null`. */
  basicProblem(text: string): string | null;
  /** Kanıta bağlı iddia denetimi (rakam ve risk sözcüğü kanıtta mı). */
  claimProblem(
    text: string,
    refs: readonly ClaimRef[],
    extraNumbers: readonly string[],
    comparativeNumbers: readonly string[],
  ): string | null;
  maskIds(text: string): string;
  humanizeIds(text: string, context: EvidenceContext): string;
  parseEvidence(
    value: unknown,
    context: EvidenceContext,
    defaultItem: string | null,
  ): { refs: ClaimRef[]; problems: string[] };
}

export interface ClaimEnv {
  context: EvidenceContext;
  /** Kullanıcının ham sorgu metni (gereksinim alıntıları buna karşı doğrulanır). */
  query: string;
  extraNumbers: readonly string[];
  comparativeNumbers: readonly string[];
  helpers: ClaimHelpers;
}

export interface ClaimsResult {
  claims: AdvisorClaimView[];
  rejected: string[];
  /** Kullanılan ürün kanıtı adresleri. */
  refs: string[];
}

const fmt = (n: number): string => n.toLocaleString("tr-TR");

function shortName(item: ProductEvidence): string {
  const words = item.title.split(/\s+/).slice(0, 4).join(" ");
  return words.length > 40 ? `${words.slice(0, 40).trimEnd()}…` : words;
}

/** Gereksinim alıntısı kullanıcının sorgusunda gerçekten var mı (Türkçe ekler için önek toleranslı). */
export function needInQuery(
  need: unknown,
  query: string,
  fold: (text: string) => string,
): string | null {
  if (typeof need !== "string") return null;
  const clean = need.trim().slice(0, 80);
  const needF = fold(clean);
  if (needF.length < 3) return null;
  const queryF = fold(query);
  if (queryF.includes(needF)) return clean;
  const words = (text: string) => text.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  const queryWords = words(queryF);
  const needWords = words(needF);
  if (needWords.length === 0) return null;
  const matched = needWords.every((w) =>
    queryWords.some(
      (q) => q === w || (Math.min(q.length, w.length) >= 4 && (q.startsWith(w) || w.startsWith(q))),
    ),
  );
  return matched ? clean : null;
}

function computeText(
  op: ComputeOp,
  item: ProductEvidence,
  vs: ProductEvidence | null,
  context: EvidenceContext,
): { text: string } | { problem: string } {
  const price = item.priceTry;
  if (price === null) return { problem: "compute_no_price" };
  if (op === "price_gap") {
    if (!vs || vs.priceTry === null || vs.id === item.id) return { problem: "compute_bad_vs" };
    const gap = price - vs.priceTry;
    if (gap === 0) return { text: `Fiyatı ${shortName(vs)} ile aynı (${fmt(price)} TL).` };
    return {
      text:
        gap > 0
          ? `${shortName(vs)} modelinden ${fmt(gap)} TL daha pahalı (${fmt(price)} TL).`
          : `${shortName(vs)} modelinden ${fmt(-gap)} TL daha düşük fiyatlı (${fmt(price)} TL).`,
    };
  }
  if (op === "price_rank") {
    const prices = context.items
      .map((candidate) => candidate.priceTry)
      .filter((p): p is number => p !== null)
      .sort((a, b) => a - b);
    if (prices.length < 3) return { problem: "compute_pool_small" };
    const rank = prices.filter((p) => p < price).length + 1;
    const scope = `değerlendirilen ${prices.length} adayın`;
    if (rank === 1) return { text: `Fiyatı ${scope} en düşüğü (${fmt(price)} TL).` };
    if (rank === prices.length) return { text: `Fiyatı ${scope} en yükseği (${fmt(price)} TL).` };
    return { text: `Fiyatı ${scope} fiyat sırasında ${rank}. (${fmt(price)} TL).` };
  }
  const budget = context.budget;
  if (!budget || (budget.maxTry === null && budget.minTry === null)) {
    return { problem: "compute_no_budget" };
  }
  if (budget.maxTry !== null) {
    return {
      text:
        price <= budget.maxTry
          ? `${fmt(price)} TL, belirttiğiniz ${fmt(budget.maxTry)} TL üst sınırın altında.`
          : `${fmt(price)} TL, belirttiğiniz ${fmt(budget.maxTry)} TL üst sınırın üzerinde.`,
    };
  }
  const min = budget.minTry as number;
  return {
    text:
      price >= min
        ? `${fmt(price)} TL, belirttiğiniz ${fmt(min)} TL alt sınırın üzerinde.`
        : `${fmt(price)} TL, belirttiğiniz ${fmt(min)} TL alt sınırın altında.`,
  };
}

function quotedRisks(refs: readonly ClaimRef[], h: ClaimHelpers): Set<string> {
  return new Set(h.riskTerms(refs.map((r) => r.quote).join(" ")));
}

/** Çıkarım/tavsiye/genel bilgi için risk denetimi: sert sınıflar yalnız ürün alıntısında, yumuşaklar gereksinimde serbest. */
function riskProblem(
  text: string,
  evidenceRisks: ReadonlySet<string>,
  needRisks: ReadonlySet<string>,
  allowSoftFromNeed: boolean,
  h: ClaimHelpers,
): string | null {
  for (const risk of h.riskTerms(text)) {
    if (evidenceRisks.has(risk)) continue;
    if (allowSoftFromNeed && SOFT_RISKS.has(risk) && needRisks.has(risk)) continue;
    return `unsupported_claim:${risk}`;
  }
  return null;
}

function numbersProblem(
  text: string,
  allowed: ReadonlySet<string>,
  h: ClaimHelpers,
): string | null {
  for (const number of h.numbersIn(text)) {
    if (!allowed.has(number)) return "number_without_evidence";
  }
  return null;
}

/** Tek bir iddia: geçerliyse görünüm, değilse ret kodu. */
function validateClaim(
  raw: unknown,
  item: ProductEvidence,
  env: ClaimEnv,
): { claim: AdvisorClaimView } | { reject: string } {
  const h = env.helpers;
  if (typeof raw !== "object" || raw === null) return { reject: "claim_shape" };
  const entry = raw as Record<string, unknown>;
  const kind = entry.kind as ClaimKind;
  if (!CLAIM_KINDS.includes(kind)) return { reject: "claim_kind_unknown" };
  const textRaw = cleanText(entry.text, CLAIM_TEXT_MAX);
  const text = textRaw ? h.maskIds(textRaw) : null;
  const { refs } = h.parseEvidence(entry.evidence, env.context, item.id);
  const own = refs.filter((r) => r.item === item.id);
  const evidenceRefs = [...new Set(refs.map((r) => r.ref))];
  const display = (value: string) => h.humanizeIds(value, env.context);
  const queryNumbers = new Set(h.numbersIn(env.query));
  const needRaw = needInQuery(entry.need, env.query, h.fold);
  const queryRisks = new Set(h.riskTerms(env.query));
  const needRisks = new Set(h.riskTerms(needRaw ?? ""));
  const reject = (why: string) => ({ reject: `${kind}:${why}` });

  switch (kind) {
    case "computed": {
      const op = entry.compute as ComputeOp;
      if (!COMPUTE_OPS.includes(op)) return reject("op_unknown");
      const vsId = typeof entry.vs === "string" ? entry.vs : null;
      const vs = vsId ? (env.context.items.find((c) => c.id === vsId) ?? null) : null;
      const built = computeText(op, item, vs, env.context);
      if ("problem" in built) return reject(built.problem);
      return { claim: { kind, text: built.text, refs: [], assembled: true } };
    }
    case "seller": {
      const quote = own[0]?.quote;
      if (!quote) return reject("no_evidence");
      if (!SELLER_CLAIM_RE.test(h.fold(quote))) return reject("not_seller_wording");
      return { claim: { kind, text: `“${quote}”`, refs: evidenceRefs, assembled: true } };
    }
    case "unknown": {
      if (!text) return reject("no_text");
      const basic = h.basicProblem(text);
      if (basic) return reject(basic);
      if (h.numbersIn(text).length > 0) return reject("digits");
      if (
        !/(belirtilmemis|yok|bulunmuyor|bilinmiyor|yer almiyor|gorunmuyor|verilmemis|net degil|belirsiz|bulunamadi|eksik)/.test(
          h.fold(text),
        )
      ) {
        return reject("not_an_unknown");
      }
      return { claim: { kind, text: display(textRaw as string), refs: [] } };
    }
    case "advice": {
      if (!text) return reject("no_text");
      if (!needRaw) return reject("need_not_in_query");
      const basic = h.basicProblem(text);
      if (basic) return reject(basic);
      const risk = riskProblem(text, new Set(), new Set([...needRisks, ...queryRisks]), true, h);
      if (risk) return reject(risk);
      const numbers = numbersProblem(text, queryNumbers, h);
      if (numbers) return reject(numbers);
      return { claim: { kind, text: display(textRaw as string), refs: [] } };
    }
    case "general": {
      if (!text) return reject("no_text");
      if (own.length === 0) return reject("no_anchor");
      const basic = h.basicProblem(text);
      if (basic) return reject(basic);
      // Genel bilgi ürüne özgü değerlendirme değildir: performans/kalite sınıfları yalnız kullanıcının sorgusunda geçiyorsa.
      const risk = riskProblem(text, new Set(), queryRisks, true, h);
      if (risk) return reject(risk);
      const allowed = new Set([...h.numbersIn(own.map((r) => r.quote).join(" ")), ...queryNumbers]);
      const numbers = numbersProblem(text, allowed, h);
      if (numbers) return reject(numbers);
      return { claim: { kind, text: display(textRaw as string), refs: evidenceRefs } };
    }
    case "inference": {
      if (!text) return reject("no_text");
      if (own.length === 0) return reject("no_anchor");
      if (!needRaw) return reject("need_not_in_query");
      if (!HEDGE_RE.test(h.fold(text))) return reject("not_conditional");
      const basic = h.basicProblem(text);
      if (basic) return reject(basic);
      const risk = riskProblem(
        text,
        quotedRisks(own, h),
        new Set([...needRisks, ...queryRisks]),
        true,
        h,
      );
      if (risk) return reject(risk);
      const allowed = new Set([
        ...h.numbersIn(own.map((r) => r.quote).join(" ")),
        ...env.extraNumbers,
        ...env.comparativeNumbers,
        ...queryNumbers,
      ]);
      const numbers = numbersProblem(text, allowed, h);
      if (numbers) return reject(numbers);
      return { claim: { kind, text: display(textRaw as string), refs: evidenceRefs } };
    }
    default: {
      // fact
      if (!text) return reject("no_text");
      if (own.length === 0) return reject("no_evidence");
      // Satıcı iddiası: başlıkta geçse de doğrulanmış gerçek gibi sunulmaz; alıntı etiketlenir.
      if (SELLER_CLAIM_RE.test(h.fold(text))) {
        const sellerQuote = own.find((r) => SELLER_CLAIM_RE.test(h.fold(r.quote)))?.quote;
        if (!sellerQuote) return reject("seller_wording_unevidenced");
        return {
          claim: { kind: "seller", text: `“${sellerQuote}”`, refs: evidenceRefs, assembled: true },
        };
      }
      const problem = h.claimProblem(text, own, env.extraNumbers, env.comparativeNumbers);
      if (problem) return reject(problem);
      return { claim: { kind, text: display(textRaw as string), refs: evidenceRefs } };
    }
  }
}

/** Anlamlı bir cevap için en az bir ürün kanıtına bağlı iddia gerekir (hesap ve belirsizlik tek başına yetmez). */
const ANCHORED = new Set<ClaimKind>(["fact", "seller", "inference"]);

export function buildClaims(raw: unknown, item: ProductEvidence, env: ClaimEnv): ClaimsResult {
  const rejected: string[] = [];
  const claims: AdvisorClaimView[] = [];
  const cap = CLAIMS_PER_PICK[env.context.tier];
  if (!Array.isArray(raw)) return { claims, rejected: ["claims_missing"], refs: [] };
  const seen = new Set<string>();
  for (const entry of raw.slice(0, cap + 2)) {
    if (claims.length >= cap) break;
    const result = validateClaim(entry, item, env);
    if ("reject" in result) {
      rejected.push(`claim:${result.reject}`);
      continue;
    }
    const key = env.helpers.fold(result.claim.text);
    if (seen.has(key)) continue;
    seen.add(key);
    claims.push(result.claim);
  }
  const refs = [...new Set(claims.flatMap((claim) => claim.refs))];
  return { claims, rejected, refs };
}

export function hasAnchoredClaim(claims: readonly AdvisorClaimView[]): boolean {
  return claims.some((claim) => ANCHORED.has(claim.kind));
}

/**
 * Sunucu yedeği: model iddiaları düşse bile doğrulanmış karar kanıtı (alıntı) varsa seçim kaybolmaz; olgu
 * doğrulanmış alıntıdan kurulur (kısa, ürün adı ve fiyat tekrarı yok).
 */
export function assembledFact(
  decisionRefs: readonly ClaimRef[],
  item: ProductEvidence,
  fold: (text: string) => string,
): AdvisorClaimView | null {
  const pick =
    decisionRefs.find((r) => r.item === item.id && r.ref.startsWith("spec:")) ??
    decisionRefs.find((r) => r.item === item.id && r.ref === "title") ??
    decisionRefs.find((r) => r.item === item.id && (r.ref === "desc" || r.ref === "model_code"));
  if (!pick) return null;
  const quote =
    pick.quote.length > 60 ? `${pick.quote.slice(0, 60).replace(/\s+\S*$/, "")}` : pick.quote;
  if (SELLER_CLAIM_RE.test(fold(quote))) {
    return { kind: "seller", text: `“${quote}”`, refs: [pick.ref], assembled: true };
  }
  const text = pick.ref.startsWith("spec:")
    ? `Özellik: ${quote}.`
    : pick.ref === "model_code"
      ? `Model kodu: ${quote}.`
      : `Başlıkta “${quote}” geçiyor.`;
  return { kind: "fact", text, refs: [pick.ref], assembled: true };
}

/** Doğrulanmış iddialardan kullanıcıya giden gerekçe metni: tür etiketleri görünür, sabit şablon ve kelime sayısı yok. */
export function composeReason(claims: readonly AdvisorClaimView[]): string {
  const parts: string[] = [];
  let length = 0;
  for (const claim of claims) {
    const label = CLAIM_LABELS[claim.kind];
    let sentence = label ? `${label}: ${claim.text}` : claim.text;
    if (!/[.!?”]$/.test(sentence)) sentence = `${sentence}.`;
    if (length + sentence.length + 1 > ADVISOR_REASON_COMPOSED_MAX && parts.length > 0) break;
    parts.push(sentence);
    length += sentence.length + 1;
  }
  return parts.join(" ");
}
