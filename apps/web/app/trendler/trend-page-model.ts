import {
  type PublicShowcase,
  type PublicTrendTaxonomy,
  SHOWCASE_CARD_LIMIT,
  type TrendSummary,
} from "@arilla/core";

/** Sekme anahtari: `featured` ("Öne Çıkanlar") ya da bir kategori slug'i (karar 0317). */
export type TrendTabKey = string;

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
  /** Tematik vitrinler (karar 0359): yayinda ve dolu olanlar, yonetimdeki sirayla. */
  themes: TrendThemeView[];
  /** Hepsi, `sort_order` sirasinda: kategorisiz/temasiz koleksiyonlar dahil hicbiri kaybolmaz. */
  all: TrendSummary[];
  /** Gorunur terim slug -> etiket (kart ust satiri icin). */
  labels: Readonly<Record<string, string>>;
}

/**
 * `/trendler` modeli (karar 0317, 0359; 0316 sunumu korunur). Girdi sirasi (`sort_order`) korunur;
 * model terim ADI bilmez: sekmeler taksonomiden, vitrinler yonetimden gelir. Bir koleksiyon hem
 * sekmelerde hem birden cok vitrinde gorunebilir. Kategori sekmesinde ana kategori uyeleri ONCE,
 * ikincil uyeler sonra. Vitrinde yoneticinin sira verdigi uyeler aynen basta kalir; sirasizlardan
 * ilk sekmede ya da onceki vitrinde zaten gorunenler ARKAYA alinir (cikarilmaz).
 */
export function buildTrendsPageModel(
  trends: readonly TrendSummary[],
  taxonomy: PublicTrendTaxonomy,
  showcases: readonly PublicShowcase[],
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

  const byId = new Map(trends.map((trend) => [trend.id, trend]));
  const seen = new Set((tabs[0]?.trends ?? []).map((trend) => trend.id));
  const themes: TrendThemeView[] = [];
  for (const showcase of showcases) {
    const members = showcase.trendIds.flatMap((id) => byId.get(id) ?? []);
    // `pinned` listedeki uyeleri sayar; `members` ayni listeden turedigi icin bas taraf korunur.
    const pinned = members.slice(0, showcase.pinned);
    const rest = members.slice(showcase.pinned);
    const ordered = [
      ...pinned,
      ...rest.filter((t) => !seen.has(t.id)),
      ...rest.filter((t) => seen.has(t.id)),
    ];
    const shown = ordered.slice(0, SHOWCASE_CARD_LIMIT);
    if (shown.length === 0) continue;
    for (const trend of shown) seen.add(trend.id);
    themes.push({
      key: showcase.slug,
      label: showcase.label,
      description: showcase.description,
      trends: shown,
    });
  }

  // Tema adi yalniz yayindaki vitrinden gelir: taslak/arsiv vitrin adi kartlarda gorunmez.
  const labels: Record<string, string> = {};
  for (const term of [...taxonomy.categories, ...showcases]) labels[term.slug] = term.label;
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
