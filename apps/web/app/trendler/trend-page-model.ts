import type { TrendSummary } from "@arilla/core";
import {
  TREND_THEMES,
  TREND_TOPICS,
  type TrendThemeKey,
  type TrendTopicKey,
  trendThemes,
  trendTopic,
} from "./trend-taxonomy.ts";

/** Sekme anahtari: "Öne Çıkanlar" ya da bir konu (karar 0316). */
export type TrendTabKey = "featured" | TrendTopicKey;

/** Tema seridinde en cok kac kart; fazlasi "Tüm koleksiyonlar"dadir. */
export const THEME_CARD_LIMIT = 4;

export interface TrendTabView {
  key: TrendTabKey;
  trends: TrendSummary[];
}

export interface TrendThemeView {
  key: TrendThemeKey;
  trends: TrendSummary[];
}

export interface TrendsPageModel {
  /** Sira: Öne Çıkanlar, sonra konular `TREND_TOPICS` sirasinda. Bos sekme yok. */
  tabs: TrendTabView[];
  /** Tema seritleri (Sezonluk, Öğrenci); bos tema yok, kart sayisi sinirli. */
  themes: TrendThemeView[];
  /** Hepsi, `sort_order` sirasinda: konusuz (genel) koleksiyonlar dahil hicbiri kaybolmaz. */
  all: TrendSummary[];
}

/**
 * `/trendler` modeli (karar 0316). Girdi sirasi (`sort_order`) her yerde korunur. Bir koleksiyon hem
 * "Öne Çıkanlar"da hem kendi konusunda hem temalarinda gorunebilir: sekmeler ayni anda gorunmez.
 * Konusu olmayan (genel, öğrenci) koleksiyonlar temalarda ve "Tüm koleksiyonlar"da erisilebilir.
 */
export function buildTrendsPageModel(trends: readonly TrendSummary[]): TrendsPageModel {
  const tabs: TrendTabView[] = [];
  const featured = trends.filter((trend) => trend.featured);
  if (featured.length > 0) tabs.push({ key: "featured", trends: featured });
  for (const topic of TREND_TOPICS) {
    const inTopic = trends.filter((trend) => trendTopic(trend) === topic);
    if (inTopic.length > 0) tabs.push({ key: topic, trends: inTopic });
  }

  // Gereksiz tekrar yok (karar 0316): ilk acik sekmede zaten gorunen koleksiyon temada tekrar
  // edilmez; bir koleksiyon en fazla bir temada gorunur (daha ozel tema, `Öğrenci`, once secer).
  // Hicbiri kaybolmaz: hepsi "Tüm koleksiyonlar"dadir.
  const shown = new Set((tabs[0]?.trends ?? []).map((trend) => trend.id));
  const themeOf = new Map<number, TrendThemeKey>();
  for (const theme of [...TREND_THEMES].reverse()) {
    for (const trend of trends) {
      if (!shown.has(trend.id) && !themeOf.has(trend.id) && trendThemes(trend).includes(theme)) {
        themeOf.set(trend.id, theme);
      }
    }
  }
  const themes: TrendThemeView[] = [];
  for (const theme of TREND_THEMES) {
    const inTheme = trends.filter((trend) => themeOf.get(trend.id) === theme);
    // Sezonda olan (yayin penceresi icinde) koleksiyon one gelir; gerisi `sort_order` sirasinda.
    const ordered = [
      ...inTheme.filter((trend) => trend.activeNow),
      ...inTheme.filter((trend) => !trend.activeNow),
    ];
    if (ordered.length > 0) themes.push({ key: theme, trends: ordered.slice(0, THEME_CARD_LIMIT) });
  }

  return { tabs, themes, all: [...trends] };
}

/** Kartin ust satiri (konu ya da tema etiketi anahtari); bulundugu sekmenin kendisi tekrar yazilmaz. */
export function trendEyebrowKey(
  trend: TrendSummary,
  context: TrendTabKey | TrendThemeKey | "all",
): { kind: "topic"; key: TrendTopicKey } | { kind: "theme"; key: TrendThemeKey } | null {
  const topic = trendTopic(trend);
  if (topic && topic !== context) return { kind: "topic", key: topic };
  const theme = trendThemes(trend).find((item) => item !== context);
  return theme ? { kind: "theme", key: theme } : null;
}

/** Dergi izgarasinda kartin yeri: ikili satirin genis/dar karti ya da uclu satirin karti. */
export type MagazineSlot = "pair-wide" | "pair-narrow" | "triple";

export interface MagazineCell {
  slot: MagazineSlot;
  /** Satirin ilk karti (tablette uclu satirin ilki tam genislik). */
  rowStart: boolean;
}

/**
 * Ikincil kartlarin satir plani (karar 0316): sayiya gore ikili ve uclu satirlar; hicbir satirda
 * tek kart kalmaz (n >= 2). Ikili satirlar genis/dar yonunu sirayla degistirir (asimetri). Kartlar
 * tekrarlanmaz, sahte kart eklenmez; yalniz dagilim degisir.
 */
export function magazineLayout(count: number): MagazineCell[] {
  const rows: number[] = [];
  let remaining = count;
  while (remaining > 0) {
    let size = rows.length % 2 === 0 ? 2 : 3;
    if (remaining - size === 1) size = size === 2 ? 3 : 2;
    if (remaining < size) size = remaining;
    rows.push(size);
    remaining -= size;
  }
  const cells: MagazineCell[] = [];
  let pairIndex = 0;
  for (const size of rows) {
    let slots: MagazineSlot[];
    if (size === 3) {
      slots = ["triple", "triple", "triple"];
    } else if (size === 2) {
      slots = pairIndex % 2 === 0 ? ["pair-wide", "pair-narrow"] : ["pair-narrow", "pair-wide"];
      pairIndex += 1;
    } else {
      slots = ["pair-wide"];
    }
    slots.forEach((slot, index) => {
      cells.push({ slot, rowStart: index === 0 });
    });
  }
  return cells;
}
