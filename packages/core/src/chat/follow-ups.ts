/**
 * Deterministik takip onerileri (plan F3 / D, karar 0246). Saf: model, DB ve ag yok.
 *
 * Oneriler gosterilen snapshot urunlerinden ve guncel niyetten turetilir; her biri mevcut
 * `ChatAction` sozlesmesini kullanir ve sunucuda `validateAction` ile yeniden dogrulanir. Fiyat
 * esigi gercek kart fiyatlarindan gelir (uydurma fiyat yok); esigin altinda en az
 * `MIN_UNDER_THRESHOLD` urun olmayan bant onerilmez. Etiketler `docs/copy.md` `chat.followup_*`.
 */
import type { ChatAction } from "./actions.ts";
import { roundTl } from "./clarify-gate.ts";
import type { SearchIntent } from "./contract.ts";

export const MAX_FOLLOW_UPS = 4;
export const MIN_UNDER_THRESHOLD = 3;
/** Bu sayidan az sonuc: gevsetme onerilir. */
export const FEW_RESULTS = 3;

export type FollowUpKind = "budget" | "cheaper" | "compare" | "relax";

export interface FollowUpItem {
  productId: number;
  /** Kurus; bilinmiyorsa null. Yaklasik (yurt disi) fiyatlar da dahil: kart fiyatiyla aynidir. */
  minPrice: number | null;
}

export interface FollowUp {
  kind: FollowUpKind;
  label: string;
  /** `compare`: istemci karsilastirma panelini acar (sunucu turu yok). */
  action: ChatAction;
}

const tl = (value: number) => `${value.toLocaleString("tr-TR")} TL`;

export const FOLLOW_UP_COPY = {
  budget: (maxTl: number) => `${tl(maxTl)} altını göster`,
  cheaper: "Daha uygun fiyatlıları göster",
  compare: (n: number) => `İlk ${n} ürünü karşılaştır`,
  relaxPrice: "Fiyat sınırını kaldır",
  relaxColors: "Renk filtresini kaldır",
  relaxBrand: "Marka filtresini kaldır",
  relaxSize: "Beden/depolama filtresini kaldır",
} as const;

/** Gercek fiyatlarin medyanindan yuvarlak esik; altinda yeterli urun yoksa null. */
export function budgetThreshold(items: readonly FollowUpItem[]): number | null {
  const prices = items
    .map((item) => item.minPrice)
    .filter((price): price is number => price !== null && price > 0)
    .sort((a, b) => a - b);
  if (prices.length < 2 * MIN_UNDER_THRESHOLD) return null;
  const median = prices[Math.floor(prices.length / 2)] as number;
  const threshold = roundTl(median);
  const under = prices.filter((price) => price <= threshold * 100).length;
  // Esik tum fiyatlari kapsiyorsa (hepsi alti) daraltma degildir.
  if (under < MIN_UNDER_THRESHOLD || under === prices.length) return null;
  return threshold;
}

/**
 * En fazla dort oneri, sira: gevsetme (az sonuc) > butce > daha uygun fiyatlilar > karsilastirma.
 * `intent` null ise (niyetsiz gorunum) oneri yok.
 */
export function buildFollowUps(
  items: readonly FollowUpItem[],
  intent: SearchIntent | null,
): FollowUp[] {
  if (!intent) return [];
  const out: FollowUp[] = [];
  if (items.length < FEW_RESULTS) {
    if (intent.priceMin !== null || intent.priceMax !== null) {
      out.push({
        kind: "relax",
        label: FOLLOW_UP_COPY.relaxPrice,
        action: { kind: "remove_filter", field: "price" },
      });
    } else if (intent.colors.length > 0) {
      out.push({
        kind: "relax",
        label: FOLLOW_UP_COPY.relaxColors,
        action: { kind: "remove_filter", field: "colors" },
      });
    } else if (intent.size !== null) {
      out.push({
        kind: "relax",
        label: FOLLOW_UP_COPY.relaxSize,
        action: { kind: "remove_filter", field: "size" },
      });
    } else if (intent.brand !== null) {
      out.push({
        kind: "relax",
        label: FOLLOW_UP_COPY.relaxBrand,
        action: { kind: "remove_filter", field: "brand" },
      });
    }
    return out;
  }
  if (intent.priceMax === null) {
    const threshold = budgetThreshold(items);
    // Alt sinirin altindaki esik gecersiz bir aralik olurdu (`set_price` reddeder).
    if (threshold !== null && (intent.priceMin === null || threshold > intent.priceMin)) {
      out.push({
        kind: "budget",
        label: FOLLOW_UP_COPY.budget(threshold),
        action: {
          kind: "set_price",
          minKurus: intent.priceMin === null ? null : intent.priceMin * 100,
          maxKurus: threshold * 100,
        },
      });
    }
  }
  if (intent.sort !== "cheapest") {
    out.push({
      kind: "cheaper",
      label: FOLLOW_UP_COPY.cheaper,
      action: { kind: "set_sort", sort: "cheapest" },
    });
  }
  const top = items.slice(0, 3).map((item) => item.productId);
  if (top.length >= 2) {
    out.push({
      kind: "compare",
      label: FOLLOW_UP_COPY.compare(top.length),
      action: { kind: "compare", productIds: top },
    });
  }
  return out.slice(0, MAX_FOLLOW_UPS);
}

/** Plan F3 bayragi: `CHAT_FOLLOWUPS=on` (varsayilan kapali). */
export function isChatFollowUpsEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env.CHAT_FOLLOWUPS?.trim() === "on";
}
