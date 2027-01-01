/**
 * Harici (SerpApi) ürünleri ManiCepte ürün uygunluğu kurallarına bağlayan UYUM KATMANI
 * (docs/decisions/0322, Faz C-1). Saf: DB, ağ, model, ortam değişkeni yok.
 *
 * Karar katalogla AYNI kurallardan gelir (`live-title-fit.ts`: kural motoru + çok dilli parça/aksesuar ayrımı +
 * istenen sınıf), üstüne harici yüzeye özgü yalnız BÜTÇE denetimi eklenir. Ürünleri genel olarak yasaklamaz:
 * - `fit`: sorgunun hedeflediği ürün türünün kendisi ve (varsa) bütçeye uyan en az bir teklifi var;
 * - `demoted`: aksesuar/parça/tema olarak değerlendirildi; ELENMEZ, ana ürünlerin ALTINA iner (kural motoru
 *   `soft_penalty` ile aynı ilke: kullanıcı aksesuar da isteyebilir, ana ürün yoksa alt sıradan görünür);
 * - `rejected`: açık olumsuzluk ("kılıf olmayan") ya da bütçeye uyan hiçbir teklifi yok. Bütçe SERT filtredir.
 *
 * Bütçe sağlayıcıya GÜVENİLMEZ (prototip ölçümü: `max_price` fiyatsız yakın-mağaza ürünü döndürdü); sunucuda
 * kuruş tamsayısı üzerinden uygulanır. Bütçe varken fiyatı olmayan/geçersiz teklif uygun sayılmaz.
 * Teklif bazında değerlendirilir: aynı ürünün bütçeye uyan başka mağaza teklifi ürünü ayakta tutar.
 */

import { compareModel, type ModelFit, wantedModels } from "./live-model-fit.ts";
import { assessTitleFit, type TitleFit, type TitleFitOptions } from "./live-title-fit.ts";
import type { LiveOfferId, LiveProduct } from "./live-types.ts";

/**
 * `uncertain`: ürünün hedef tür olup olmadığı DOĞRULANAMIYOR (aksesuar sorgusunda istenen sınıf bilinmiyor).
 * Ana ürün sayılmaz ama kesinlikle ilgisiz de denmez: `fit` ile `demoted` arasında gösterilir.
 *
 * `alternative` (karar 0322 eki): ürün türü doğru ama sorgudaki MODEL/NESİL/VARYANTtan farklı (iPhone 15 isteyene 16,
 * 15 Pro, 15 Plus). Ana sonuçta GÖSTERİLMEZ ve elenmez: oturumda ayrı tutulur, kullanıcı isterse ayrıca değerlendirilir.
 */
export type LiveFitVerdict = "fit" | "uncertain" | "demoted" | "alternative" | "rejected";

export type LiveFitReason =
  | "accessory_or_part"
  | "rule_demoted"
  | "rule_conditional"
  | "rule_excluded"
  | "other_model"
  | "theme_word"
  | "requested_class_missing"
  | "unverifiable_class"
  | "over_budget"
  | "under_budget"
  | "price_unknown_with_budget"
  | "price_outlier_low";

export type OfferBudget = "no_budget" | "in" | "over" | "under" | "unpriced";

export interface LiveFitOptions extends TitleFitOptions {
  /** Aramanın metinsel hâli (katalogla aynı: `intentSearchText`). */
  queryText: string;
  /** TL tamsayı (niyetteki `priceMin`/`priceMax`); yoksa `null`. */
  priceMinTl: number | null;
  priceMaxTl: number | null;
}

export interface LiveOfferFit {
  offerId: LiveOfferId;
  titleFit: TitleFit;
  /** Başlığın sorgudaki model/nesil/varyanta göre durumu (`unknown` = kısıtlama yok). */
  model: ModelFit;
  budget: OfferBudget;
  /** Başlık ana ürün VE bütçe uygun. */
  eligible: boolean;
  reasons: LiveFitReason[];
}

export interface LiveProductFit {
  verdict: LiveFitVerdict;
  reasons: LiveFitReason[];
  offers: LiveOfferFit[];
  /** Bütçeye ve ürün türüne uyan teklifler (arayüzün gösterebileceği mağazalar). */
  eligibleOfferIds: LiveOfferId[];
}

function budgetOf(priceKurus: number | null, o: LiveFitOptions): OfferBudget {
  if (o.priceMinTl === null && o.priceMaxTl === null) return "no_budget";
  if (priceKurus === null) return "unpriced";
  if (o.priceMaxTl !== null && priceKurus > o.priceMaxTl * 100) return "over";
  if (o.priceMinTl !== null && priceKurus < o.priceMinTl * 100) return "under";
  return "in";
}

function titleReasons(fit: TitleFit): LiveFitReason[] {
  if (fit.isMain) return [];
  if (fit.certainty === "uncertain") return ["unverifiable_class"];
  const reasons: LiveFitReason[] = [];
  if (fit.outcome === "exclude") reasons.push("rule_excluded");
  else if (fit.outcome === "conditional") reasons.push("rule_conditional");
  else if (fit.outcome === "demote") reasons.push("rule_demoted");
  if (fit.partOrAccessory) reasons.push("accessory_or_part");
  if (fit.theme) reasons.push("theme_word");
  if (fit.accessoryQuery && fit.requestedClassHit === false)
    reasons.push("requested_class_missing");
  return reasons;
}

const BUDGET_REASON: Partial<Record<OfferBudget, LiveFitReason>> = {
  over: "over_budget",
  under: "under_budget",
  unpriced: "price_unknown_with_budget",
};

const isOtherModel = (model: ModelFit): boolean =>
  model === "other_generation" || model === "other_tier";

export function assessLiveFit(product: LiveProduct, options: LiveFitOptions): LiveProductFit {
  const wanted = wantedModels(options.queryText);
  const offers: LiveOfferFit[] = product.offers.map((offer) => {
    const titleFit = assessTitleFit(options.queryText, offer.title, options);
    const model = compareModel(wanted, offer.title);
    const budget = budgetOf(offer.price.kurus, options);
    const reasons = titleReasons(titleFit);
    const budgetReason = BUDGET_REASON[budget];
    if (budgetReason) reasons.push(budgetReason);
    return {
      offerId: offer.id,
      titleFit,
      model,
      budget,
      eligible:
        titleFit.isMain && !isOtherModel(model) && (budget === "in" || budget === "no_budget"),
      reasons,
    };
  });

  const budgetOk = offers.filter((o) => o.budget === "in" || o.budget === "no_budget");
  const eligible = budgetOk.filter((o) => o.titleFit.isMain && !isOtherModel(o.model));
  if (eligible.length > 0) {
    return {
      verdict: "fit",
      reasons: [],
      offers,
      eligibleOfferIds: eligible.map((o) => o.offerId),
    };
  }
  // Bütçeye uyan teklif yok: SERT eleme (bütçe filtresi deterministik ve bağlayıcıdır).
  if (budgetOk.length === 0) {
    const reasons = [
      ...new Set(
        offers.flatMap((o) =>
          BUDGET_REASON[o.budget] ? [BUDGET_REASON[o.budget] as LiveFitReason] : [],
        ),
      ),
    ];
    return { verdict: "rejected", reasons, offers, eligibleOfferIds: [] };
  }
  // Ürün türü doğru, model/nesil/varyant farklı: ana sonuçtan ayrılır ("alternatif model"), elenmez.
  const otherModel = budgetOk.filter((o) => o.titleFit.isMain && isOtherModel(o.model));
  if (otherModel.length > 0) {
    return {
      verdict: "alternative",
      reasons: ["other_model"],
      offers,
      eligibleOfferIds: otherModel.map((o) => o.offerId),
    };
  }
  // Bütçeye uyan teklifler var ama başlıkları ana ürün değil: yalnız açık olumsuzluk elenir.
  const survivors = budgetOk.filter((o) => o.titleFit.outcome !== "exclude");
  if (survivors.length === 0) {
    return { verdict: "rejected", reasons: ["rule_excluded"], offers, eligibleOfferIds: [] };
  }
  // Doğrulanamayan (belirsiz) teklif varsa ürün KESİNLİKLE ilgisiz değildir: `uncertain`.
  if (survivors.some((o) => o.titleFit.certainty === "uncertain")) {
    return { verdict: "uncertain", reasons: ["unverifiable_class"], offers, eligibleOfferIds: [] };
  }
  // Aksesuar sorgusunda istenen sınıfı taşımayan başlık ana ürün değildir ama aksesuar yasağı da yoktur.
  const reasons = [...new Set(survivors.flatMap((o) => o.reasons))];
  return { verdict: "demoted", reasons, offers, eligibleOfferIds: [] };
}

export interface LiveFitResult {
  /** Sıra: `fit` (sağlayıcı sırası korunur), `uncertain`, `demoted`. `rejected` görünmez. */
  shown: { product: LiveProduct; fit: LiveProductFit }[];
  rejected: { product: LiveProduct; fit: LiveProductFit }[];
  /** Model/nesil/varyantı sorgudan farklı ürünler (ana sonuçta yok; kullanıcı isterse gösterilir). */
  alternatives: { product: LiveProduct; fit: LiveProductFit }[];
  stats: {
    total: number;
    fit: number;
    uncertain: number;
    demoted: number;
    alternative: number;
    rejected: number;
    /** Koşullu elemeyle (havuzda yeterli ana ürün varken) elenen ürün sayısı. */
    conditionalDropped: number;
    /** Ana ürün sorgusunda kesin yanlış tür (aksesuar/parça/tema/kural aşağı itmesi) olduğu için listeden çıkarılanlar. */
    wrongTypeDropped: number;
    rejectedByBudget: number;
  };
}

/**
 * Kesin yanlış tür (karar 0412): başlık sorulan ürünün parça/aksesuarı (çok dilli ayrım), tür sözü yalnız tema
 * ("Klavye Tasarımlı Yapboz") ya da kural setinin o türe bağladığı aksesuar sınıfı. Bu ürünler ana ürün sorgusunda
 * ilgili ürün eksikliğini DOLDURMAZ: listeden çıkar ve sonuç yoksa boş durum dürüstçe gösterilir. Aksesuar sorgusunda
 * ("gözlük kılıfı") hiçbiri uygulanmaz: istenen sınıf zaten ana ürün sayılır.
 */
const WRONG_TYPE_REASONS: readonly LiveFitReason[] = [
  "accessory_or_part",
  "theme_word",
  "rule_demoted",
];

/**
 * Numaralı cihaz sorgusunda (iPhone 15, Galaxy S24...) başlığı cihaz gibi görünen ama fiyatı havuzun çok altında kalan
 * ürünler kılıf/koruyucu/baskı gibi aksesuar sızıntısıdır (gerçek E2E: "Iphone 15 Plus" ₺529, havuz medyanı ≈ ₺50.000).
 * Başlıktan ayırt edilemediği için YALNIZ fiyat aykırılığıyla yakalanır: ana sonuçtan ve alternatiflerden `demoted`a iner
 * (ELENMEZ, ana ürünlerin altında "aksesuarı olabilir" notuyla görünür). Yalnız model numaralı sorguda ve havuzda en az
 * `MIN_PRICED_FOR_OUTLIER` fiyatlı ürün varken çalışır; genel kategori sorgularında (geniş fiyat aralığı) uygulanmaz.
 */
const MIN_PRICED_FOR_OUTLIER = 4;
const OUTLIER_RATIO = 0.15;

function lowestEligibleKurus(product: LiveProduct, fit: LiveProductFit): number | null {
  const eligible = new Set(fit.eligibleOfferIds);
  const prices = product.offers
    .filter((o) => eligible.size === 0 || eligible.has(o.id))
    .map((o) => o.price.kurus)
    .filter((k): k is number => k !== null && k > 0);
  return prices.length > 0 ? Math.min(...prices) : null;
}

function demoLowPriceOutliers<T extends { product: LiveProduct; fit: LiveProductFit }>(
  assessed: T[],
  options: LiveFitOptions,
): T[] {
  if (wantedModels(options.queryText) === null) return assessed;
  // Aksesuar sorgusunda ("iphone 15 kılıf") ucuz ürünler zaten istenen şeydir; kural yalnız ana ürün sorgusundadır.
  if (assessed.some((a) => a.fit.offers.some((o) => o.titleFit.accessoryQuery))) return assessed;
  const pool = assessed
    .filter((a) => a.fit.verdict === "fit" || a.fit.verdict === "alternative")
    .map((a) => ({ entry: a, kurus: lowestEligibleKurus(a.product, a.fit) }))
    .filter((p): p is { entry: T; kurus: number } => p.kurus !== null);
  if (pool.length < MIN_PRICED_FOR_OUTLIER) return assessed;
  const sorted = pool.map((p) => p.kurus).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? (sorted[mid] as number)
      : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
  const outliers = new Set(
    pool.filter((p) => p.kurus < median * OUTLIER_RATIO).map((p) => p.entry),
  );
  if (outliers.size === 0) return assessed;
  return assessed.map((a) =>
    outliers.has(a)
      ? {
          ...a,
          fit: {
            ...a.fit,
            verdict: "demoted" as const,
            reasons: ["price_outlier_low" as const],
            eligibleOfferIds: [],
          },
        }
      : a,
  );
}

/** Kural motorunun koşullu eleme eşiği (`minMainInPool`) yoksa varsayılan (karar 0225: 10). */
const DEFAULT_MIN_MAIN_IN_POOL = 10;

/**
 * Havuz düzeyi uyum: ürünleri sınıflar ve KOŞULLU kuralı katalogla aynı biçimde uygular: koşullu aksesuar,
 * havuzda `minMainInPool` ya da daha fazla ana ürün varsa elenir; yoksa yalnız aşağı iner.
 */
export function fitLiveProducts(
  products: readonly LiveProduct[],
  options: LiveFitOptions,
): LiveFitResult {
  const assessed = demoLowPriceOutliers(
    products.map((product) => ({ product, fit: assessLiveFit(product, options) })),
    options,
  );
  const fits = assessed.filter((a) => a.fit.verdict === "fit");
  const uncertain = assessed.filter((a) => a.fit.verdict === "uncertain");
  const demotedAll = assessed.filter((a) => a.fit.verdict === "demoted");
  const rejected = assessed.filter((a) => a.fit.verdict === "rejected");
  const alternatives = assessed.filter((a) => a.fit.verdict === "alternative");

  const threshold =
    assessed
      .flatMap((a) => a.fit.offers.map((o) => o.titleFit.minMainInPool))
      .find((k): k is number => k !== null) ?? DEFAULT_MIN_MAIN_IN_POOL;
  const dropConditional = fits.length >= threshold;
  // Aksesuar sorgusu sorgu düzeyinde bir özelliktir: herhangi bir teklifte işaretliyse tüm havuz için geçerlidir.
  const accessoryQuery = assessed.some((a) => a.fit.offers.some((o) => o.titleFit.accessoryQuery));
  const demoted: typeof demotedAll = [];
  let conditionalDropped = 0;
  let wrongTypeDropped = 0;
  for (const entry of demotedAll) {
    if (!accessoryQuery && entry.fit.reasons.some((r) => WRONG_TYPE_REASONS.includes(r))) {
      wrongTypeDropped++;
      rejected.push({ ...entry, fit: { ...entry.fit, verdict: "rejected" } });
      continue;
    }
    const conditionalOnly =
      entry.fit.reasons.includes("rule_conditional") &&
      !entry.fit.reasons.includes("rule_demoted") &&
      !entry.fit.reasons.includes("accessory_or_part") &&
      !entry.fit.reasons.includes("theme_word");
    if (dropConditional && conditionalOnly) {
      conditionalDropped++;
      rejected.push({ ...entry, fit: { ...entry.fit, verdict: "rejected" } });
    } else {
      demoted.push(entry);
    }
  }

  return {
    shown: [...fits, ...uncertain, ...demoted],
    rejected,
    alternatives,
    stats: {
      total: products.length,
      fit: fits.length,
      uncertain: uncertain.length,
      demoted: demoted.length,
      alternative: alternatives.length,
      rejected: rejected.length,
      conditionalDropped,
      wrongTypeDropped,
      rejectedByBudget: rejected.filter((r) =>
        r.fit.reasons.some(
          (x) => x === "over_budget" || x === "under_budget" || x === "price_unknown_with_budget",
        ),
      ).length,
    },
  };
}
