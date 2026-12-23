/**
 * Ana sayfa Keşfet kuralları (karar 0264). Saf veri + saf fonksiyonlar → birim testli.
 * Kategori sınırı mevcut hiyerarşi üzerindedir (`category.path` öneki; alt kategoriler
 * dahil), sonradan arayüzde gizleme değil sorgu seviyesinde uygulanır.
 */

/** Minimum güncel ürün fiyatı: 250 TL (kuruş). Gevşetilmez. */
export const HOME_DISCOVER_MIN_PRICE_KURUS = 25_000;

/** Havuzun üst sınırı: istemci bunun içinden ihtiyacı kadarını gösterir (sınırsız yükleme yok). */
export const HOME_DISCOVER_POOL_SIZE = 60;

export type HomeDiscoverGroup =
  | "kadin"
  | "erkek"
  | "ayakkabi"
  | "canta"
  | "moda-aksesuar"
  | "parfum"
  | "elektronik"
  | "teknoloji-aksesuar";

/** Üst gruplar: çeşitlilik payı bunlar arasında dağıtılır. */
export type HomeDiscoverFamily = "moda" | "parfum" | "elektronik";

export const GROUP_FAMILY: Record<HomeDiscoverGroup, HomeDiscoverFamily> = {
  kadin: "moda",
  erkek: "moda",
  ayakkabi: "moda",
  canta: "moda",
  "moda-aksesuar": "moda",
  parfum: "parfum",
  elektronik: "elektronik",
  "teknoloji-aksesuar": "elektronik",
};

/** Havuzdaki hedef pay (toplamı 1). Moda dört alt gruba bölünür; parfüm ve elektronik ezilmez. */
export const FAMILY_SHARE: Record<HomeDiscoverFamily, number> = {
  moda: 0.45,
  parfum: 0.15,
  elektronik: 0.4,
};

/** Dahil edilen `category.path` önekleri (alt kategoriler dahil). */
export const HOME_DISCOVER_INCLUDE: ReadonlyArray<{ group: HomeDiscoverGroup; path: string }> = [
  { group: "kadin", path: "moda/kadin-giyim" },
  { group: "erkek", path: "moda/erkek-giyim" },
  { group: "ayakkabi", path: "moda/ayakkabi" },
  { group: "canta", path: "moda/canta" },
  { group: "moda-aksesuar", path: "moda/aksesuar" },
  { group: "parfum", path: "saglik-kozmetik/kozmetik/parfum" },
  { group: "elektronik", path: "elektronik/telefon/cep-telefonu" },
  { group: "elektronik", path: "elektronik/ses/kulaklik" },
  { group: "elektronik", path: "elektronik/ses/hoparlor" },
  { group: "elektronik", path: "elektronik/bilgisayar/dizustu" },
  { group: "elektronik", path: "elektronik/bilgisayar/tablet" },
  { group: "elektronik", path: "elektronik/giyilebilir/akilli-saat" },
  { group: "elektronik", path: "elektronik/giyilebilir/akilli-bileklik" },
  { group: "elektronik", path: "elektronik/kamera/aksiyon-kamerasi" },
  { group: "elektronik", path: "elektronik/kamera/drone" },
  { group: "elektronik", path: "elektronik/tv-goruntu/projeksiyon" },
  { group: "elektronik", path: "elektronik/oyun/konsol" },
  { group: "teknoloji-aksesuar", path: "elektronik/telefon/aksesuar" },
  { group: "teknoloji-aksesuar", path: "elektronik/bilgisayar/klavye-mouse" },
  { group: "teknoloji-aksesuar", path: "elektronik/giyilebilir/kordon" },
  { group: "teknoloji-aksesuar", path: "elektronik/kamera/aksesuar" },
  { group: "teknoloji-aksesuar", path: "elektronik/oyun/aksesuar" },
  { group: "teknoloji-aksesuar", path: "elektronik/guc-batarya/sarj-cihazi" },
];

/**
 * Kesin dışlananlar (dahil edilen bir önekin altında olsalar bile): iç giyim, mayo,
 * yedek parça / bileşen / pil. Kapsam dışı kökler (ev, mutfak, temizlik, gıda, bebek
 * bakım) zaten `HOME_DISCOVER_INCLUDE` dışındadır.
 */
export const HOME_DISCOVER_EXCLUDE: readonly string[] = [
  "moda/kadin-giyim/ic-giyim",
  "moda/kadin-giyim/mayo-bikini",
  "moda/erkek-giyim/ic-giyim",
  "elektronik/bilesen",
  "elektronik/bilgisayar/bilesen",
  "elektronik/guc-batarya/batarya",
];

export interface PoolCandidate {
  productId: number;
  group: HomeDiscoverGroup;
  /** Grup içi günlük sıra (1'den). */
  groupRank: number;
  /** Aynı modelin renk/teklif kopyalarını ayıklamak için; yoksa ürün kimliği. */
  dedupeKey: string;
}

/** Başlıktan normalize anahtar: büyük/küçük harf, noktalama ve çoklu boşluk farkı yok sayılır. */
export function normalizeTitleKey(title: string): string {
  return title
    .toLocaleLowerCase("tr-TR")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Çeşitlilik harmanı: her aday `rank / pay` puanı alır; düşük puan önce gelir. Böylece
 * aileler hedef paylarına göre iç içe geçer, bir kategori ızgarayı domine edemez; aile
 * içinde gruplar sırayla döner (grup-içi sıra eşitliği aileyi grup sayısına böler).
 * Aynı `dedupeKey` ikinci kez alınmaz. Sonuç deterministiktir.
 */
export function interleaveCandidates<T extends PoolCandidate>(
  candidates: readonly T[],
  limit: number,
): T[] {
  const familyGroups = new Map<HomeDiscoverFamily, Set<HomeDiscoverGroup>>();
  for (const c of candidates) {
    const family = GROUP_FAMILY[c.group];
    const set = familyGroups.get(family) ?? new Set<HomeDiscoverGroup>();
    set.add(c.group);
    familyGroups.set(family, set);
  }
  // Yalnız adayı olan ailelerin payları yeniden normalize edilir.
  const total = [...familyGroups.keys()].reduce((sum, f) => sum + FAMILY_SHARE[f], 0) || 1;
  const scored = candidates.map((c) => {
    const family = GROUP_FAMILY[c.group];
    const share = FAMILY_SHARE[family] / total;
    const groups = familyGroups.get(family)?.size ?? 1;
    return { c, score: c.groupRank / (share / groups) };
  });
  scored.sort((a, b) => a.score - b.score || a.c.productId - b.c.productId);
  const seen = new Set<string>();
  const out: T[] = [];
  for (const { c } of scored) {
    if (seen.has(c.dedupeKey)) continue;
    seen.add(c.dedupeKey);
    out.push(c);
    if (out.length >= limit) break;
  }
  return out;
}
