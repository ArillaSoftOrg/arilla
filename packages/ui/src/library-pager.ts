/**
 * Kutuphane paneli sayfalamasi: API yalniz `nextCursor` verir (toplam yok), bu yuzden
 * istemci gectigi sayfalarin imlec yiginini tutar. Saf fonksiyonlar; durum React'te.
 */
export interface LibraryPager {
  /** cursors[i] = (i + 1). sayfanin imleci; ilk sayfa icin null. */
  readonly cursors: readonly (string | null)[];
}

export function initialPager(): LibraryPager {
  return { cursors: [null] };
}

export function pagerPage(pager: LibraryPager): number {
  return pager.cursors.length;
}

export function pagerCursor(pager: LibraryPager): string | null {
  return pager.cursors[pager.cursors.length - 1] ?? null;
}

/** Sonraki sayfa imleci yoksa `null` doner (durum degismez). */
export function pagerNext(pager: LibraryPager, nextCursor: string | null): LibraryPager | null {
  if (nextCursor === null) return null;
  return { cursors: [...pager.cursors, nextCursor] };
}

/** Ilk sayfadaysa `null` doner. */
export function pagerPrev(pager: LibraryPager): LibraryPager | null {
  if (pager.cursors.length <= 1) return null;
  return { cursors: pager.cursors.slice(0, -1) };
}

/** "2" ya da, sonraki sayfa varsa, "2+" (toplam bilinmez). */
export function pagerLabel(pager: LibraryPager, hasNext: boolean): string {
  return `${pagerPage(pager)}${hasNext ? "+" : ""}`;
}
