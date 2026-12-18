/**
 * `/trendler` kategori/tema okuma modeli (karar 0317, F3). Sunum kuralı bilmez: yalnız görünür
 * terimleri ve koleksiyonların GÖRÜNÜR terimlerdeki üyeliğini taşır. Gizli terim ve gizli terime
 * yapılan atamalar çıktıya hiç girmez.
 */
export interface PublicTrendTerm {
  slug: string;
  label: string;
  /** Sayfa/sekme çizim sırası. */
  sortOrder: number;
  /** Tekilleştirme önceliği (küçük = yüksek); yalnız temalarda anlamlı. */
  dedupeRank: number;
  /** Tema açıklaması; yok = null (arayüz boş alan çizmez). Kategorilerde hep null. */
  description: string | null;
}

/** Koleksiyonun görünür terimlerdeki üyeliği (slug). */
export interface TrendTermClassification {
  primary: string | null;
  secondary: string[];
  /** Tema üyelikleri, tema `sort_order` sırasında. */
  themes: string[];
}

export interface PublicTrendTaxonomy {
  /** Görünür kategoriler, `sort_order, id` sırasında. */
  categories: PublicTrendTerm[];
  /** Görünür temalar, `sort_order, id` sırasında. */
  themes: PublicTrendTerm[];
}

export type PublicTrendsSource = "terms" | "legacy";

/**
 * Okuma geçişi bayrağı (karar 0317): `TRENDS_TERM_READ=on` ise ilişkilerden okunur; aksi halde
 * (varsayılan) eski `category`/`trend_type` sütunlarından AYNI modele türetilir. Geri alma = bayrağı
 * kapatmak; veri ve şema değişmez.
 */
export function isTrendTermReadEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env.TRENDS_TERM_READ?.trim() === "on";
}

/**
 * Geçiş öncesi (bayrak kapalı) davranışın taksonomisi: eski uygulamanın temsil edebildiği 3 kategori ve
 * 2 tema. `0151` tohumuyla aynı slug/sıra; tekilleştirmede Öğrenci önce (eski davranış). Yalnız
 * geri alma yolunda kullanılır; terim tabloları olmadan çalışır.
 */
export const LEGACY_TAXONOMY: PublicTrendTaxonomy = {
  categories: [
    {
      slug: "moda-aksesuar",
      label: "Moda & Aksesuar",
      sortOrder: 10,
      dedupeRank: 100,
      description: null,
    },
    { slug: "ev-yasam", label: "Ev & Yaşam", sortOrder: 30, dedupeRank: 100, description: null },
    {
      slug: "guzellik-kisisel-bakim",
      label: "Güzellik & Bakım",
      sortOrder: 40,
      dedupeRank: 100,
      description: null,
    },
  ],
  themes: [
    {
      slug: "sezonluk",
      label: "Sezonluk",
      sortOrder: 10,
      dedupeRank: 100,
      description: "Mevsime ve döneme göre seçilmiş koleksiyonlar.",
    },
    {
      slug: "ogrenci",
      label: "Öğrenci",
      sortOrder: 20,
      dedupeRank: 10,
      description: "Kampüse, yurda ve yeni döneme hazırlık.",
    },
  ],
};

const LEGACY_PRIMARY: Readonly<Record<string, string>> = {
  moda: "moda-aksesuar",
  guzellik: "guzellik-kisisel-bakim",
  "ev-yasam": "ev-yasam",
};

export function legacyClassification(row: {
  category: string;
  trendType: string;
}): TrendTermClassification {
  const themes: string[] = [];
  if (row.trendType !== "evergreen") themes.push("sezonluk");
  if (row.category === "ogrenci") themes.push("ogrenci");
  return { primary: LEGACY_PRIMARY[row.category] ?? null, secondary: [], themes };
}
