/**
 * Deterministik takip onerileri (plan F3 / D, karar 0246). Saf: model, DB ve ag yok.
 *
 * Oneriler gosterilen snapshot urunlerinden ve guncel niyetten turetilir; her biri mevcut
 * `ChatAction` sozlesmesini kullanir ve sunucuda `validateAction` ile yeniden dogrulanir. Fiyat
 * esigi gercek kart fiyatlarindan gelir (uydurma fiyat yok); esigin altinda en az
 * `MIN_UNDER_THRESHOLD` urun olmayan bant onerilmez. Etiketler `docs/copy.md` `chat.followup_*`.
 */
import type { FacetProfileView } from "../clarification/policy.ts";
import type { ChatAction } from "./actions.ts";
import { roundTl } from "./clarify-gate.ts";
import type { SearchIntent } from "./contract.ts";

export const MAX_FOLLOW_UPS = 4;
export const MIN_UNDER_THRESHOLD = 3;
/** Bu sayidan az sonuc: gevsetme onerilir. */
export const FEW_RESULTS = 3;

export type FollowUpKind = "budget" | "cheaper" | "compare" | "relax" | "facet";

/** Facet onerisi icin en az doluluk ve deger payi (uydurma deger yok: yalniz profilden). */
export const FACET_MIN_FILL = 0.6;
export const FACET_MIN_SHARE = 0.1;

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
  facet: (value: string) => `${value} olanları göster`,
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
/**
 * Kategorinin facet profilinden en ayirt edici ozniteligin en yaygin degeri (plan F3, karar 0252).
 * Niyette zaten olan oznitelik onerilmez. Profil yoksa ya da dolu oznitelik yoksa null.
 */
export function facetFollowUp(
  profile: FacetProfileView | null,
  intent: SearchIntent,
): FollowUp | null {
  if (!profile) return null;
  let best: { key: string; value: string; share: number; spread: number } | null = null;
  for (const [key, attribute] of Object.entries(profile.attributes)) {
    if (Object.hasOwn(intent.attributes, key) || attribute.fill < FACET_MIN_FILL) continue;
    const values = attribute.values.filter((v) => v.share >= FACET_MIN_SHARE && v.value.trim());
    if (values.length < 2) continue;
    // Tek degerin baskin oldugu oznitelik ayirt etmez: en buyuk payi en kucuk olani sec.
    const top = [...values].sort((a, b) => b.share - a.share)[0] as {
      value: string;
      share: number;
    };
    const spread = 1 - top.share;
    if (!best || spread > best.spread) best = { key, value: top.value, share: top.share, spread };
  }
  if (!best || !/^[a-z][a-z_]{0,23}$/.test(best.key)) return null;
  const value = best.value.trim().slice(0, 40);
  return {
    kind: "facet",
    label: FOLLOW_UP_COPY.facet(value),
    action: { kind: "add_attribute", key: best.key, value },
  };
}

export function buildFollowUps(
  items: readonly FollowUpItem[],
  intent: SearchIntent | null,
  profile: FacetProfileView | null = null,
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
  const facet = facetFollowUp(profile, intent);
  if (facet) out.push(facet);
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
