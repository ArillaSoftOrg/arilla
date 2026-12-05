/**
 * Sohbet blok düzeni v2 (karar 0200): saf yardımcılar. DB/React yok.
 */

/** Değerlendirme metninden ÖNCE gösterilen ilk kart sayısı (karar 0201). */
export const COMMENTARY_HEAD_COUNT = 4;
/** Yeni blokta ilk görünen kart sayısı; devamı "Tüm N sonucu gör" ile. */
export const REVEAL_INITIAL_COUNT = 6;
/** Alternatifler şeridi (karar 0202): en az bu kadar gerçek alternatif yoksa şerit çizilmez; en çok bu kadar gösterilir. */
export const ALTERNATIVES_MIN = 3;
export const ALTERNATIVES_MAX = 8;
/** Katalog + internet kartlarının sekme başına üst sınırı. */
export const CHAT_TAB_ITEM_CAP = 30;

/** Katalog kartı sayısına göre internet kartlarına kalan yer (toplam <= `cap`). */
export function webCardLimit(catalogCount: number, cap: number = CHAT_TAB_ITEM_CAP): number {
  return Math.max(0, cap - catalogCount);
}

/** Kademeli gösterim: kaç kart görünür, düğme gerekli mi? */
export function revealPlan(
  total: number,
  expanded: boolean,
  initial: number = REVEAL_INITIAL_COUNT,
): { visible: number; needsButton: boolean } {
  const needsButton = total > initial;
  return { visible: expanded || !needsButton ? total : initial, needsButton };
}
