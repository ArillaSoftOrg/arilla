/**
 * Katalog yeterliliği (docs/decisions/0322, Faz C-1): katalog sonucu kullanıcının isteğini KARŞILIYOR mu?
 * Saf: DB, ağ, model, ortam değişkeni, saat yok. Ham sonuç sayısı TEK kriter DEĞİLDİR.
 *
 * Girdi, mevcut aramanın çıktısıdır (`IntentSearchResult`: `outcome` + `droppedForPrice` + `relaxed`); yeni
 * sinyal üretilmez. Değerlendirilenler:
 * - eşleşme kalitesi: sonuç kipi (`results`/`fallback`/`empty`) ve ürün başına `match.tier` (yalnız `exact`);
 * - ürün türü ve aksesuar: başlık, sorgunun hedeflediği ürün türünün kendisi mi (`assessTitleFit`: kural
 *   motoru + çok dilli parça/aksesuar ayrımı + istenen sınıf + tema sözü);
 * - kategori ve kısıtlar: gevşetilen `category` / `token:*` SERT, `color` / `size` YUMUŞAK gevşetmedir;
 * - bütçe: bütçe dışı ve (bütçe varken) fiyatsız ürün uygun sayılmaz; `droppedForPrice` baskı sinyalidir;
 * - kullanılabilirlik: stokta olmayan ürün uygun sayılmaz;
 * - kesilme: arama süresi dolduysa "yok" DENMEZ (`unknown`; karar 0206/0226).
 *
 * Eşik kaynağı ve sınırları `ADEQUATE_MIN_QUALIFYING` yorumunda ve `live-calibration.test.ts`te. Kipler/katman/
 * gevşetme sinyallerinin eşikleri DB'li canlı ölçüm (`bench:search`) olmadan kalibre EDİLEMEZ; bu yüzden onlar
 * için eşik uydurulmadı: yalnız anlamları kullanıldı (`exact` olmayan ürün uygun değildir, sert gevşetme uygun
 * değildir).
 */
import type {
  FallbackReason,
  MatchTier,
  Relaxation,
  SearchOutcomeMode,
  SearchStageId,
} from "../search/fallback/types.ts";
import { assessTitleFit } from "./live-title-fit.ts";

/**
 * Yeterli sayılması için gereken en az UYGUN ana ürün sayısı.
 *
 * Kaynak: dondurulmuş kapı baseline'ı (`search/eval/benchmark/fixtures/gate-baseline.json`, 51 sorgu, gerçek
 * arama çıktısı + hakem etiketi). Hakemin "primary" saydığı kart sayısı sorgu başına 3 değerini HİÇ almıyor:
 * 0-2 olanlar dar/yok sorgulardır (katalogda olmayan ürün, çok dar öznitelik, yedek parça), 4 ve üstü sağlıklı
 * sorgulardır (47 sorgunun 36'sı). 3 bu boşluktaki en küçük tamsayıdır ve "iki ürünü karşılaştırıp bir yedek
 * göstermek" (mevcut `safe-compare` ve Composer en az iki ürün ister) için gereken en az sayıdır. Değer,
 * `live-calibration.test.ts` ile veriden yeniden doğrulanır: boşluk kapanırsa test kırılır ve eşik yeniden
 * türetilir.
 */
export const ADEQUATE_MIN_QUALIFYING = 3;

export type CatalogVerdict =
  /** Katalog isteği karşılıyor: canlı aramaya gerek yok. */
  | "adequate"
  /**
   * Az sayıda uygun ürün var (1..eşik-1) ya da yeterli sayıda ürün var ama hiçbiri güçlü kanıt taşımıyor (hepsi
   * renk/beden gevşetilmiş ya da yaklaşık TL fiyatlı).
   */
  | "thin"
  /** Uygun ana ürün yok (boş, yalnız yakın sonuç, hepsi aksesuar/parça, bütçe dışı, gevşetilmiş). */
  | "inadequate"
  /** Katalog aramasının süresi doldu: eksik olabilir; yeniden denenmelidir, "yok" denmez. */
  | "unknown";

export type AdequacyReason =
  | "catalog_truncated"
  | "no_results"
  | "no_exact_match"
  | "no_qualifying_main"
  | "all_accessory_or_part"
  | "constraint_relaxed"
  | "budget_excludes"
  | "out_of_stock"
  | "unverified_only"
  | "few_qualifying"
  | "weak_evidence_only"
  | "adequate";

/** Arama çıktısının bu fonksiyonun okuduğu alt kümesi (yapısal; `SearchResultItem` ve `RankedSearchItem` uyar). */
export interface AdequacyItem {
  title: string;
  /** Kuruş; yoksa `null`. */
  minPrice: number | null;
  inStock?: boolean | null;
  /** Yaklaşık TL (yurt dışı teklif) ise dolu. */
  foreignPrice?: object | null;
  match: {
    tier: MatchTier;
    stage?: SearchStageId;
    relaxed: readonly Relaxation[];
  };
}

export interface CatalogAdequacyInput {
  /** Aramanın metinsel hâli (`intentSearchText`): kural planı bundan kurulur. */
  queryText: string;
  /** TL tamsayı (niyetteki `priceMin`/`priceMax`); yoksa `null`. */
  priceMinTl: number | null;
  priceMaxTl: number | null;
  outcome: {
    mode: SearchOutcomeMode;
    items: readonly AdequacyItem[];
    trace: { truncated: boolean; fallbackReason?: FallbackReason | null };
  };
  /** `IntentSearchResult.droppedForPrice`: kart fiyatı filtre fiyatını ihlal ettiği için elenenler. */
  droppedForPrice: number;
}

export interface AdequacyMetrics {
  mode: SearchOutcomeMode;
  total: number;
  exact: number;
  /** Uygun ana ürün (yumuşak gevşetme dahil). */
  qualifying: number;
  /** Uygun ve hiçbir (yumuşak dahil) gevşetme taşımayan, yaklaşık fiyatsız ana ürün. */
  strongQualifying: number;
  accessoryOrPart: number;
  /** Doğrulanamayan (ana ürün sayılmayan ama kesinlikle ilgisiz de olmayan) ürün sayısı. */
  uncertain: number;
  accessoryShare: number;
  hardRelaxed: number;
  softRelaxed: number;
  nearMiss: number;
  overBudget: number;
  unpricedWithBudget: number;
  outOfStock: number;
  droppedForPrice: number;
  truncated: boolean;
}

export interface CatalogAdequacy {
  verdict: CatalogVerdict;
  reasons: AdequacyReason[];
  metrics: AdequacyMetrics;
}

const isHardRelax = (r: Relaxation): boolean => r === "category" || r.startsWith("token:");
const isSoftRelax = (r: Relaxation): boolean => r === "color" || r === "size";

export function assessCatalogAdequacy(input: CatalogAdequacyInput): CatalogAdequacy {
  const { outcome } = input;
  const hasBudget = input.priceMinTl !== null || input.priceMaxTl !== null;
  const m = {
    exact: 0,
    qualifying: 0,
    strongQualifying: 0,
    accessoryOrPart: 0,
    uncertain: 0,
    hardRelaxed: 0,
    softRelaxed: 0,
    nearMiss: 0,
    overBudget: 0,
    unpricedWithBudget: 0,
    outOfStock: 0,
  };

  for (const item of outcome.items) {
    if (item.match.tier !== "exact") {
      m.nearMiss++;
      continue;
    }
    m.exact++;
    if (item.match.relaxed.some(isHardRelax)) {
      m.hardRelaxed++;
      continue;
    }
    const fit = assessTitleFit(input.queryText, item.title);
    if (fit.certainty === "uncertain") {
      m.uncertain++;
      continue;
    }
    if (!fit.isMain) {
      m.accessoryOrPart++;
      continue;
    }
    if (hasBudget) {
      if (item.minPrice === null) {
        m.unpricedWithBudget++;
        continue;
      }
      if (
        (input.priceMaxTl !== null && item.minPrice > input.priceMaxTl * 100) ||
        (input.priceMinTl !== null && item.minPrice < input.priceMinTl * 100)
      ) {
        m.overBudget++;
        continue;
      }
    }
    if (item.inStock === false) {
      m.outOfStock++;
      continue;
    }
    const soft = item.match.relaxed.some(isSoftRelax);
    if (soft) m.softRelaxed++;
    m.qualifying++;
    if (!soft && !item.foreignPrice) m.strongQualifying++;
  }

  const total = outcome.items.length;
  const metrics: AdequacyMetrics = {
    mode: outcome.mode,
    total,
    ...m,
    accessoryShare: total === 0 ? 0 : +(m.accessoryOrPart / total).toFixed(2),
    droppedForPrice: input.droppedForPrice,
    truncated: outcome.trace.truncated,
  };

  const finish = (verdict: CatalogVerdict, reasons: AdequacyReason[]): CatalogAdequacy => ({
    verdict,
    reasons,
    metrics,
  });

  // Kesilmiş arama "yok" demek değildir (karar 0206/0226); yeterli kanıt toplandıysa yeterlidir.
  if (m.strongQualifying < ADEQUATE_MIN_QUALIFYING && outcome.trace.truncated) {
    return finish("unknown", ["catalog_truncated"]);
  }
  if (outcome.mode === "empty") return finish("inadequate", ["no_results"]);
  if (outcome.mode === "fallback") return finish("inadequate", ["no_exact_match"]);

  // Doğrulanamayan ürün varken yetersizlik KANITLANAMAZ: otomatik canlı çağrı tetiklenmez (`thin`).
  if (m.qualifying === 0 && m.uncertain > 0) return finish("thin", ["unverified_only"]);

  if (m.qualifying === 0) {
    const reasons: AdequacyReason[] = ["no_qualifying_main"];
    if (m.accessoryOrPart > 0 && m.accessoryOrPart + m.nearMiss >= total - m.hardRelaxed) {
      reasons.push("all_accessory_or_part");
    }
    if (m.hardRelaxed > 0) reasons.push("constraint_relaxed");
    if (m.overBudget + m.unpricedWithBudget > 0 || input.droppedForPrice > 0)
      reasons.push("budget_excludes");
    if (m.outOfStock > 0) reasons.push("out_of_stock");
    return finish("inadequate", reasons);
  }

  if (m.strongQualifying < ADEQUATE_MIN_QUALIFYING) {
    const reasons: AdequacyReason[] = [];
    if (m.qualifying < ADEQUATE_MIN_QUALIFYING) reasons.push("few_qualifying");
    else reasons.push("weak_evidence_only");
    if (input.droppedForPrice > 0 || m.overBudget > 0) reasons.push("budget_excludes");
    return finish("thin", reasons);
  }
  return finish("adequate", ["adequate"]);
}
