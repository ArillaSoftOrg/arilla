/**
 * Sohbet içi görsel karşılaştırmanın verisi (karar 0268; saf: DB/ağ/model yok). Girdi, ekrandaki
 * snapshot ürünleridir. Yalnız kartta doğrulanabilen alanlar karşılaştırılır; kazanan, öneri ya da
 * gerekçe üretilmez. Bilinmeyen değer `null` kalır.
 */
import type { SearchResultItem } from "../search/result-types.ts";
import { tokens } from "./compare-fit-guard.ts";
import { specTokens, titleCondition } from "./safe-compare.ts";

export const COMPARISON_MIN = 2;
export const COMPARISON_MAX = 3;

export interface PriceGap {
  /** TL (kartla aynı yuvarlama); en yüksek - en düşük. */
  amountTry: number;
  /** En yüksek fiyata göre yüzde. */
  percent: number;
  /** Kurla çevrilmiş fiyat var: tutar yaklaşıktır. */
  approximate: boolean;
  /** Seçenekli ürün var: fiyatlar başlangıç fiyatıdır. */
  startingPrices: boolean;
}

export interface ChatComparisonRow {
  key: "condition" | "brand" | "store" | "offers" | "titleValues";
  /** `items` ile aynı sırada; `null` = bilinmiyor / ayırt edici değer yok. */
  values: (string | null)[];
}

export interface ChatComparisonView {
  items: SearchResultItem[];
  /** Ürünlerden birinin fiyatı yoksa ya da ürün durumları farklıysa `null`. */
  priceGap: PriceGap | null;
  /** Başlıklardaki ürün durumları aynı değil: fiyat farkı avantaj gibi sunulmaz. */
  conditionMismatch: boolean;
  rows: ChatComparisonRow[];
}

function priceGapOf(items: readonly SearchResultItem[]): PriceGap | null {
  const prices: number[] = [];
  for (const item of items) {
    if (item.minPrice === null || item.minPrice <= 0) return null;
    prices.push(Math.round(item.minPrice / 100));
  }
  const high = Math.max(...prices);
  const amountTry = high - Math.min(...prices);
  return {
    amountTry,
    percent: Math.round((amountTry / high) * 100),
    approximate: items.some((item) => item.foreignPrice !== undefined),
    startingPrices: items.some((item) => item.priceFromVariants === true),
  };
}

/** Başlıkta görünen, diğer ürünlerin başlığında OLMAYAN rakamlı değerler (en çok 3). */
function titleValues(items: readonly SearchResultItem[], userTerms: string): (string | null)[] {
  const own = new Set(tokens(userTerms));
  const specs = items.map((item) => specTokens(item.title).filter((t) => !own.has(t.key)));
  return specs.map((list, index) => {
    const others = new Set(specs.filter((_, j) => j !== index).flatMap((o) => o.map((t) => t.key)));
    const unique = list.filter((t) => !others.has(t.key)).slice(0, 3);
    return unique.length > 0 ? unique.map((t) => t.text).join(", ") : null;
  });
}

/**
 * 2–3 FARKLI ürün için karşılaştırma; aksi halde `null`. Sıra korunur.
 * `userTerms`: kullanıcının yazdığı belirteçler "fark" olarak tekrarlanmaz.
 */
export function buildComparisonView(
  products: readonly SearchResultItem[],
  userTerms = "",
): ChatComparisonView | null {
  const items = [...new Map(products.map((p) => [p.productId, p])).values()];
  if (items.length < COMPARISON_MIN || items.length > COMPARISON_MAX) return null;
  const conditions = items.map((i) => titleCondition(i.title));
  const conditionMismatch = new Set(conditions).size > 1;
  const rows: ChatComparisonRow[] = [
    { key: "condition", values: conditions },
    { key: "brand", values: items.map((i) => i.brandName?.trim() || null) },
    { key: "store", values: items.map((i) => i.merchantName?.trim() || null) },
    {
      key: "offers",
      values: items.map((i) => (i.offerCount && i.offerCount > 0 ? String(i.offerCount) : null)),
    },
    { key: "titleValues", values: titleValues(items, userTerms) },
  ];
  return {
    items,
    priceGap: conditionMismatch ? null : priceGapOf(items),
    conditionMismatch,
    rows: rows.filter((row) => row.values.some((value) => value !== null)),
  };
}
