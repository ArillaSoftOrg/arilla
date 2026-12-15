/**
 * Tür etiketli iddia sözleşmesi (karar 0307). SAF tipler ve sabitler; hiçbir yere bağımlı değildir.
 *
 * Danışmanın bir ürün hakkında yazdığı her cümle bir TÜRDÜR ve türüne göre doğrulanır; geçersiz tek bir iddia
 * yalnız kendisini düşürür (seçim ve diğer geçerli iddialar kalır). Türler:
 *
 * - `fact`      ürüne özgü doğrulanmış olgu: ürün kanıtından (başlık/özellik/açıklama) birebir alıntıya bağlı;
 * - `seller`    satıcı iddiası ("orijinal", "garantili"): bağımsız doğrulanmış gerçek gibi sunulmaz, alıntı etiketlenir;
 * - `computed`  hesaplanan olgu: fiyat farkı, fiyat sırası, bütçe konumu. Metni SUNUCU yazar, model rakam yazmaz;
 * - `general`   genel teknik bilgi: ürüne özgü değildir, ürün kanıtındaki bir ifadeye dayanak (anchor) bağlıdır;
 * - `inference` kanıta dayalı koşullu çıkarım: dayandığı ürün özelliği (alıntı) ve kullanıcı gereksinimi (sorgudan
 *               alıntı) doğrulanır; çekinceli ("görünüyor", "olabilir") yazılır, kesin performans iddiası olamaz;
 * - `advice`    kullanıcı ihtiyacına özgü tavsiye: gereksinim sorgudan alıntılanır;
 * - `unknown`   belirsizlik: kanıtta olmayan ve karar için önemli bilgi.
 */
export const CLAIM_KINDS = [
  "fact",
  "seller",
  "computed",
  "general",
  "inference",
  "advice",
  "unknown",
] as const;
export type ClaimKind = (typeof CLAIM_KINDS)[number];

/** Hesaplanan iddianın türü; metni sunucu üretir. */
export const COMPUTE_OPS = ["price_gap", "price_rank", "budget_fit"] as const;
export type ComputeOp = (typeof COMPUTE_OPS)[number];

/** Kullanıcıya görünen tür etiketi; `null` ise düz cümle (olgu ve hesap). */
export const CLAIM_LABELS: Record<ClaimKind, string | null> = {
  fact: null,
  seller: "Satıcı ifadesi",
  computed: null,
  general: "Genel bilgi",
  inference: "Çıkarım",
  advice: "Tavsiye",
  unknown: "Belirsiz",
};

/** Doğrulanmış, kullanıcıya giden iddia. */
export interface AdvisorClaimView {
  kind: ClaimKind;
  text: string;
  /** Dayandığı ürün kanıtı adresleri (`title`, `spec:ram_gb` ...). */
  refs: string[];
  /** Sunucu kanıttan kurdu (model metni değil). */
  assembled?: boolean;
}

/** Bir pick'te modelin yazabileceği en çok iddia (kanıt düzeyine göre şema bunu daraltır). */
export const CLAIMS_PER_PICK: Record<"title_only" | "partial" | "rich", number> = {
  title_only: 3,
  partial: 4,
  rich: 5,
};

export const CLAIM_TEXT_MAX = 240;
export const ADVISOR_REASON_COMPOSED_MAX = 640;

/**
 * Koşullu çıkarım çekincesi (katlanmış metin). Çıkarım kesin hüküm değil, kanıttan çıkan olasılıktır:
 * "RTX 5070 oyun için daha üst bir sınıf görünüyor" geçer, "RTX 5070 akıcı oynatır" geçmez.
 */
export const HEDGE_RE =
  /(gorunuyor|gorunmekte|olabilir|olabilecek|muhtemel|beklenir|genellikle|cikarilabilir|isaret ed|ihtimal|dusunulebilir|sayilabilir|anlamina gelebilir|olmasi beklenir|tercih edilebilir|isine yarayabilir|uygun olabilir|ise yarar gorunuyor)/;

/** Satıcı/pazarlama iddiası sözcükleri (katlanmış). Başlıkta geçse de bağımsız doğrulanmış gerçek değildir. */
export const SELLER_CLAIM_RE =
  /(?<![a-z0-9])(?:orijinal\w*|garantili|yetkili|resmi|sertifikal\w*|%\s?100|cok satan|en iyi|ithalatci\w*)(?![a-z0-9])/;

/**
 * Çıkarım ve tavsiyede ASLA kanıtsız kullanılamayan risk sınıfları (yalnız ürün kanıtının kendisinde geçiyorsa serbest):
 * ölçülebilir performans, süre, dayanıklılık, malzeme, uyumluluk, stok/teslimat/garanti, küme geneli üstünlük.
 */
export const HARD_RISKS: ReadonlySet<string> = new Set([
  "fps",
  "tgp",
  "battery_life",
  "longevity",
  "durability",
  "cooling",
  "warranty",
  "stock",
  "delivery",
  "freshness",
  "authentic",
  "compat",
  "material",
  "scope_superlative",
  "longlasting_scent",
]);

/**
 * Yumuşak sınıflar (genel nitelendirme): yalnız kullanıcının KENDİ gereksiniminde geçiyorsa ve çekinceli yazılmışsa
 * çıkarımda kullanılabilir ("oyun performansı" isteyen kullanıcıya "RTX 5070 bu amaca daha uygun görünüyor").
 */
export const SOFT_RISKS: ReadonlySet<string> = new Set([
  "performance",
  "quality",
  "silence",
  "weight",
]);
