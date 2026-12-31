import { displayTitleMap } from "@arilla/core";

/**
 * Markayi kendi satirinda gosteren kartlarin kisa basliklari (karar 0396): kisaltma ayni
 * (karar 0282), yalnizca markayi basliga eklemez; boylece marka iki kez yazilmaz. Ham baslik
 * markayla basliyorsa oldugu gibi kalir.
 */
export function cardTitles(
  items: readonly { productId: number; title: string }[],
): Map<number, string> {
  return displayTitleMap(items.map(({ productId, title }) => ({ productId, title })));
}
