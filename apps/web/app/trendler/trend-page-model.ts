import { type PublicTrendTaxonomy, pickDedupeTheme, type TrendSummary } from "@arilla/core";

/** Sekme anahtari: `featured` ("Öne Çıkanlar") ya da bir kategori slug'i (karar 0317). */
export type TrendTabKey = string;

/** Tema seridinde en cok kac kart; fazlasi "Tüm koleksiyonlar"dadir. */
export const THEME_CARD_LIMIT = 4;

export interface TrendTabView {
  key: TrendTabKey;
  /** Kategori etiketi (DB); `featured` icin null (arayuz metni). */
  label: string | null;
  trends: TrendSummary[];
}

export interface TrendThemeView {
  key: string;
  label: string;
  /** DB'den; yok = null (arayuz alt metin cizmez). */
  description: string | null;
  trends: TrendSummary[];
}

export interface TrendsPageModel {
  /** Sira: Öne Çıkanlar, sonra gorunur kategoriler `sort_order` sirasinda. Bos sekme yok. */
  tabs: TrendTabView[];
  /** Tema seritleri `sort_order` sirasinda; gizli/bos tema yok, kart sayisi sinirli. */
  themes: TrendThemeView[];
  /** Hepsi, `sort_order` sirasinda: kategorisiz/temasiz koleksiyonlar dahil hicbiri kaybolmaz. */
  all: TrendSummary[];
  /** Gorunur terim slug -> etiket (kart ust satiri icin). */
  labels: Readonly<Record<string, string>>;
}

/**
 * `/trendler` modeli (karar 0317; 0316 sunumu korunur). Girdi sirasi (`sort_order`) her yerde korunur;
 * model terim ADI bilmez: sekmeler ve seritler taksonomiden gelir. Bir koleksiyon hem "Öne
 * Çıkanlar"da hem kategorilerinde hem temasinda gorunebilir. Kategori sekmesinde ana kategori uyeleri
 * ONCE, ikincil uyeler sonra (her grup kendi icinde girdi sirasinda). Kategorisiz ya da temasiz
 * koleksiyon eski `category`ya dusmez; yalniz "Tüm koleksiyonlar"dadir.
 */
export function buildTrendsPageModel(
  trends: readonly TrendSummary[],
  taxonomy: PublicTrendTaxonomy,
): TrendsPageModel {
  const tabs: TrendTabView[] = [];
  const featured = trends.filter((trend) => trend.featured);
  if (featured.length > 0) tabs.push({ key: "featured", label: null, trends: featured });
  for (const category of taxonomy.categories) {
    const primary = trends.filter((trend) => trend.classification?.primary === category.slug);
    const secondary = trends.filter((trend) =>
      trend.classification?.secondary.includes(category.slug),
    );
    const members = [...primary, ...secondary];
    if (members.length > 0)
      tabs.push({ key: category.slug, label: category.label, trends: members });
  }

  // Gereksiz tekrar yok: ilk acik sekmede zaten gorunen koleksiyon temada tekrar edilmez; bir
  // koleksiyon en fazla bir temada gorunur (`dedupe_rank`, sonra `sort_order`, sonra `id`).
  // Hicbiri kaybolmaz: hepsi "Tüm koleksiyonlar"dadir.
  const shown = new Set((tabs[0]?.trends ?? []).map((trend) => trend.id));
  const themeBySlug = new Map(
    taxonomy.themes.map((theme, index) => [theme.slug, { theme, index }]),
  );
  const themeOf = new Map<number, string>();
  for (const trend of trends) {
    if (shown.has(trend.id)) continue;
    const candidates = (trend.classification?.themes ?? []).flatMap((slug) => {
      const entry = themeBySlug.get(slug);
      return entry
        ? [
            {
              id: entry.index,
              dedupeRank: entry.theme.dedupeRank,
              sortOrder: entry.theme.sortOrder,
              slug,
            },
          ]
        : [];
    });
    const winner = pickDedupeTheme(candidates);
    if (winner) themeOf.set(trend.id, winner.slug);
  }
  const themes: TrendThemeView[] = [];
  for (const theme of taxonomy.themes) {
    const inTheme = trends.filter((trend) => themeOf.get(trend.id) === theme.slug);
    // Sezonda olan (yayin penceresi icinde) koleksiyon one gelir; gerisi `sort_order` sirasinda.
    const ordered = [
      ...inTheme.filter((trend) => trend.activeNow),
      ...inTheme.filter((trend) => !trend.activeNow),
    ];
    if (ordered.length > 0) {
      themes.push({
        key: theme.slug,
        label: theme.label,
        description: theme.description,
        trends: ordered.slice(0, THEME_CARD_LIMIT),
      });
    }
  }

  const labels: Record<string, string> = {};
  for (const term of [...taxonomy.categories, ...taxonomy.themes]) labels[term.slug] = term.label;
  return { tabs, themes, all: [...trends], labels };
}

/**
 * Kartin ust satiri (etiket): ana kategori (bulundugu sekme degilse); yoksa ya da sekmenin kendisiyse
 * bulundugu baglam disindaki ilk tema. Bulundugu sekme/serit tekrar yazilmaz.
 */
export function trendEyebrow(
  trend: TrendSummary,
  context: string,
  labels: Readonly<Record<string, string>>,
): string | null {
  const primary = trend.classification?.primary;
  if (primary && primary !== context && labels[primary]) return labels[primary] ?? null;
  const theme = trend.classification?.themes.find((slug) => slug !== context && labels[slug]);
  return theme ? (labels[theme] ?? null) : null;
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
