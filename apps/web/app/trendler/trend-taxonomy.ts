import type { TrendSummary } from "@arilla/core";

/**
 * Trend konu sistemi (karar 0316). Hedef yapi: "Öne Çıkanlar" (`featured`) + asagidaki 9 konu, bu
 * sirayla. Etiketler arayuz metnidir (`trend-copy.ts`); burada yalniz anahtar ve sira.
 */
export const TREND_TOPICS = [
  "moda-aksesuar",
  "teknoloji",
  "ev-yasam",
  "guzellik-bakim",
  "spor-outdoor",
  "hobi-eglence",
  "anne-bebek-cocuk",
  "otomobil-aksesuar",
  "evcil-hayvan",
] as const;
export type TrendTopicKey = (typeof TREND_TOPICS)[number];

/** Temalar ana kategori degildir (karar 0316 §2); bir koleksiyon birden cok temada olabilir. */
export const TREND_THEMES = ["sezonluk", "ogrenci"] as const;
export type TrendThemeKey = (typeof TREND_THEMES)[number];

/**
 * GECIS DONEMI adaptoru (karar 0316 §8): bugunku `trend.category` degerini hedef konuya esler.
 * Kalici `topic` alani (migration) gelince YALNIZ bu fonksiyon degisir; bilesenler konu anahtari ile
 * calisir. `ogrenci` ve `genel` konu almaz (temada / genel akista gorunur).
 */
export function trendTopic(trend: Pick<TrendSummary, "category">): TrendTopicKey | null {
  switch (trend.category) {
    case "moda":
      return "moda-aksesuar";
    case "guzellik":
      return "guzellik-bakim";
    case "ev-yasam":
      return "ev-yasam";
    default:
      return null;
  }
}

/**
 * Temalar: Sezonluk = mevsimlik ya da kampanya koleksiyonu (`trend_type`); Öğrenci = gecis donemi
 * icin `category = 'ogrenci'` (kalici tema alani gelince bu da yalniz burada degisir).
 */
export function trendThemes(trend: Pick<TrendSummary, "category" | "trendType">): TrendThemeKey[] {
  const themes: TrendThemeKey[] = [];
  if (trend.trendType !== "evergreen") themes.push("sezonluk");
  if (trend.category === "ogrenci") themes.push("ogrenci");
  return themes;
}

/**
 * Eski bolum capalari (karar 0316 oncesi `/trendler#trend-<anahtar>`): yeni sekmeye ya da tema
 * bolumune yonlenir. Bilinmeyen ya da zaten yeni olan capa icin null.
 */
export type LegacyAnchorTarget =
  | { kind: "tab"; key: "featured" | TrendTopicKey }
  | { kind: "section"; id: string };

export function resolveLegacyTrendAnchor(hash: string): LegacyAnchorTarget | null {
  switch (hash.replace(/^#/, "")) {
    case "trend-moda":
      return { kind: "tab", key: "moda-aksesuar" };
    case "trend-guzellik":
      return { kind: "tab", key: "guzellik-bakim" };
    case "trend-now":
    case "trend-seasonal":
      return { kind: "section", id: "trend-tema-sezonluk" };
    case "trend-ogrenci":
      return { kind: "section", id: "trend-tema-ogrenci" };
    default:
      return null;
  }
}
