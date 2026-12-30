/**
 * Kimlik eşleşmesi senaryoları (karar 0357). Başlıklar SENTETİKTİR (üretim verisi değil): her satır bir kullanıcı
 * isteğini ve katalogda dönebilecek başlıkları anlatır. Kurallar kategoriye özel değildir; senaryolar farklı ürün
 * ailelerinde AYNI mantığın çalıştığını gösterir: aynı model → bulundu; benzer model, başka hat/kapasite, aksesuar,
 * başka marka → bulunamadı.
 */
export type ScenarioSource = "photo" | "text" | "link";
export type ExpectedKind =
  | "exact"
  | "other_color"
  | "variant_conflict_only"
  | "similar_only"
  | "accessory_only"
  | "none"
  | "not_wanted";

export interface IdentityScenario {
  id: string;
  family: string;
  source: ScenarioSource;
  /** photo: `exactQuery`; text: kullanıcı sorgusu; link: kaynak başlığı. */
  request: string;
  brand?: string | null;
  gtin?: string | null;
  /** Link turu: çözümleme katmanının verdiği liste boyutları (kimlik kanıtı orada). */
  linkLists?: { same: number; variants: number; similar: number };
  catalog: { title: string; brandName?: string | null; gtin?: string | null }[];
  expect: ExpectedKind;
}

const c = (title: string, brandName: string | null = null) => ({ title, brandName });

export const IDENTITY_SCENARIOS: readonly IdentityScenario[] = [
  // --- Fotoğraf: modelin yüksek güvenle okuduğu marka+model (exactQuery) ---
  {
    id: "photo-phone-exact",
    family: "telefon",
    source: "photo",
    request: "Samsung Galaxy S24 Ultra",
    catalog: [
      c("Samsung Galaxy S24 Ultra 256 GB Titanyum Siyah Akıllı Telefon", "Samsung"),
      c("Samsung Galaxy S24 128 GB Akıllı Telefon", "Samsung"),
      c("Samsung Galaxy S23 Ultra 256 GB", "Samsung"),
    ],
    expect: "exact",
  },
  {
    id: "photo-phone-line-conflict",
    family: "telefon",
    source: "photo",
    request: "Apple iPhone 15 Pro",
    brand: "Apple",
    catalog: [
      c("Apple iPhone 15 Pro Max 256 GB", "Apple"),
      c("Apple iPhone 15 Plus 128 GB", "Apple"),
    ],
    expect: "variant_conflict_only",
  },
  {
    id: "photo-headphone-previous-gen",
    family: "kulaklık",
    source: "photo",
    request: "Sony WH-1000XM5",
    catalog: [
      c("Sony WH-1000XM4 Kablosuz Kulak Üstü Kulaklık", "Sony"),
      c("Sony WH-CH520 Bluetooth Kulaklık", "Sony"),
    ],
    expect: "similar_only",
  },
  {
    id: "photo-keyboard-exact",
    family: "klavye",
    source: "photo",
    request: "Logitech MX Keys S",
    catalog: [c("Logitech MX Keys S Kablosuz Klavye Grafit", "Logitech")],
    expect: "exact",
  },
  {
    id: "photo-keyboard-accessory-only",
    family: "klavye",
    source: "photo",
    request: "Logitech K380",
    catalog: [
      c("Logitech K380 için Silikon Klavye Kılıfı Koruyucu", null),
      c("Logitech K380 Keyboard Case Cover Taşıma Çantası", null),
    ],
    expect: "accessory_only",
  },
  {
    id: "photo-shoe-exact",
    family: "ayakkabı",
    source: "photo",
    request: "Nike Air Force 1",
    catalog: [
      c("Nike Air Force 1 '07 Erkek Spor Ayakkabı Beyaz", "Nike"),
      c("Nike Air Max 90 Erkek Ayakkabı", "Nike"),
    ],
    expect: "exact",
  },
  {
    id: "photo-shoe-other-model",
    family: "ayakkabı",
    source: "photo",
    request: "Adidas Samba OG",
    catalog: [
      c("Adidas Gazelle Erkek Spor Ayakkabı", "Adidas"),
      c("Adidas Superstar Ayakkabı", "Adidas"),
    ],
    expect: "similar_only",
  },
  {
    id: "photo-other-color",
    family: "telefon",
    source: "photo",
    request: "Xiaomi Redmi Note 13 Mavi",
    catalog: [c("Xiaomi Redmi Note 13 128 GB Siyah Akıllı Telefon", "Xiaomi")],
    expect: "other_color",
  },
  {
    id: "photo-perfume-volume",
    family: "parfüm",
    source: "photo",
    request: "Dior Sauvage Eau de Parfum 100 ml",
    catalog: [c("Dior Sauvage Eau de Parfum 60 ml Erkek Parfüm", "Dior")],
    expect: "similar_only",
  },
  {
    id: "photo-appliance-code-suffix",
    family: "küçük ev aleti",
    source: "photo",
    request: "Philips Airfryer XXL HD9650",
    catalog: [
      c("Philips HD9650/90 Airfryer XXL Fritöz", "Philips"),
      c("Philips HD9252 Airfryer Fritöz", "Philips"),
    ],
    expect: "exact",
  },
  {
    id: "photo-appliance-sibling-model",
    family: "küçük ev aleti",
    source: "photo",
    request: "Philips Airfryer HD9252",
    catalog: [c("Philips HD9650/90 Airfryer XXL Fritöz", "Philips")],
    expect: "similar_only",
  },
  {
    id: "photo-wrong-brand-same-code",
    family: "kulaklık",
    source: "photo",
    request: "JBL Tune 510BT",
    brand: "JBL",
    catalog: [c("Anker Tune 510BT Muadil Kulaklık", "Anker")],
    expect: "similar_only",
  },
  {
    id: "photo-low-confidence-no-identity",
    family: "çanta",
    source: "photo",
    // Güven yüksek değilse `exactQuery` hiç üretilmez (karar 0340): kimlik istenmemiştir.
    request: "",
    catalog: [c("Kadın Omuz Çantası Deri", null)],
    expect: "not_wanted",
  },
  {
    id: "photo-empty-catalog",
    family: "oyun konsolu",
    source: "photo",
    request: "Sony PlayStation 5 Slim",
    brand: "Sony",
    catalog: [],
    expect: "none",
  },
  {
    id: "photo-unrelated-catalog",
    family: "saat",
    source: "photo",
    request: "Casio F-91W",
    catalog: [c("Mekanik Erkek Kol Saati Deri Kayış", null), c("Akıllı Saat Bileklik", null)],
    expect: "none",
  },

  // --- Metin: yalnız model işareti (harf+rakam) varsa kimlik vardır ---
  {
    id: "text-keyboard-model",
    family: "klavye",
    source: "text",
    request: "logitech k380 klavye",
    catalog: [c("Logitech K380 Bluetooth Çoklu Cihaz Klavye", "Logitech")],
    expect: "exact",
  },
  {
    id: "text-keyboard-model-missing",
    family: "klavye",
    source: "text",
    request: "logitech k380 klavye",
    brand: "Logitech",
    catalog: [
      c("Logitech K480 Bluetooth Klavye", "Logitech"),
      c("Logitech MK270 Kablosuz Klavye Mouse Seti", "Logitech"),
      c("Logitech K120 Kablolu Klavye", "Logitech"),
    ],
    expect: "similar_only",
  },
  {
    id: "text-accessory-query-satisfied",
    family: "telefon aksesuarı",
    source: "text",
    request: "samsung s24 ultra kılıf",
    catalog: [c("Samsung S24 Ultra Silikon Kılıf Şeffaf", null)],
    expect: "exact",
  },
  {
    id: "text-generic-no-identity",
    family: "kulaklık",
    source: "text",
    request: "kablosuz kulaklık",
    catalog: [c("Bluetooth Kablosuz Kulaklık", null)],
    expect: "not_wanted",
  },
  {
    id: "text-size-is-not-identity",
    family: "televizyon",
    source: "text",
    request: "55 inç smart tv",
    catalog: [c("55 inç 4K Smart LED TV", null)],
    expect: "not_wanted",
  },
  {
    id: "text-capacity-is-not-identity",
    family: "depolama",
    source: "text",
    request: "512 gb ssd",
    catalog: [c("512 GB NVMe SSD", null)],
    expect: "not_wanted",
  },
  {
    id: "text-quantity-is-not-identity",
    family: "çadır",
    source: "text",
    request: "samsung 2 kişilik",
    brand: "Samsung",
    catalog: [c("2 Kişilik Çadır", null)],
    expect: "not_wanted",
  },
  {
    id: "text-numeric-model-with-brand",
    family: "telefon",
    source: "text",
    request: "iphone 15 pro 256 gb",
    brand: "Apple",
    catalog: [c("Apple iPhone 15 Pro 256 GB Natürel Titanyum", "Apple")],
    expect: "exact",
  },
  {
    id: "text-numeric-model-variant-conflict",
    family: "telefon",
    source: "text",
    request: "iphone 15 pro",
    brand: "Apple",
    catalog: [c("Apple iPhone 15 Pro Max 512 GB", "Apple")],
    expect: "variant_conflict_only",
  },
  {
    id: "text-numeric-model-no-brand-not-detected",
    family: "telefon",
    source: "text",
    request: "iphone 15",
    brand: null,
    catalog: [c("Apple iPhone 15 128 GB", "Apple")],
    expect: "not_wanted",
  },
  {
    id: "text-laptop-model",
    family: "bilgisayar",
    source: "text",
    request: "lenovo ideapad 3 15iau7",
    catalog: [c("Lenovo IdeaPad 3 15IAU7 82RK Dizüstü Bilgisayar", "Lenovo")],
    expect: "exact",
  },
  {
    id: "text-vacuum-model-missing",
    family: "süpürge",
    source: "text",
    request: "dyson v15 detect",
    brand: "Dyson",
    catalog: [
      c("Dyson V8 Absolute Kablosuz Süpürge", "Dyson"),
      c("Dyson V11 Kablosuz Süpürge", "Dyson"),
    ],
    expect: "similar_only",
  },
  {
    id: "text-skincare-no-model",
    family: "cilt bakımı",
    source: "text",
    request: "nemlendirici yüz kremi",
    catalog: [c("Nemlendirici Yüz Kremi 50 ml", null)],
    expect: "not_wanted",
  },
  {
    id: "text-drill-model",
    family: "hırdavat",
    source: "text",
    request: "bosch gsb 13 re matkap",
    brand: "Bosch",
    catalog: [c("Bosch GSB 13 RE Darbeli Matkap", "Bosch")],
    expect: "exact",
  },
  {
    id: "text-tire-size-not-identity",
    family: "otomotiv",
    source: "text",
    request: "205/55r16 lastik",
    catalog: [c("205/55 R16 91V Yaz Lastiği", null)],
    expect: "not_wanted",
  },

  // --- Link: kimlik kanıtı çözümleme katmanının listelerinde (karar 0035) ---
  {
    id: "link-same-found",
    family: "telefon",
    source: "link",
    request: "Apple iPhone 15 128 GB",
    linkLists: { same: 1, variants: 2, similar: 6 },
    catalog: [],
    expect: "exact",
  },
  {
    id: "link-variants-only",
    family: "telefon",
    source: "link",
    request: "Apple iPhone 15 128 GB",
    linkLists: { same: 0, variants: 2, similar: 6 },
    catalog: [],
    expect: "variant_conflict_only",
  },
  {
    id: "link-similar-only",
    family: "kulaklık",
    source: "link",
    request: "Sony WH-1000XM5",
    linkLists: { same: 0, variants: 0, similar: 8 },
    catalog: [],
    expect: "similar_only",
  },
  {
    id: "link-nothing",
    family: "bilgisayar",
    source: "link",
    request: "Lenovo Legion 5 Pro",
    linkLists: { same: 0, variants: 0, similar: 0 },
    catalog: [],
    expect: "none",
  },
  {
    id: "link-gtin-exact",
    family: "kozmetik",
    source: "link",
    request: "Marka Serum 30 ml",
    gtin: "8690000000011",
    catalog: [{ title: "Serum 30 ml Cilt Bakım", brandName: null, gtin: "08690000000011" }],
    expect: "exact",
  },
  {
    id: "link-gtin-different-product",
    family: "kozmetik",
    source: "link",
    request: "Marka Serum 30 ml",
    gtin: "8690000000011",
    catalog: [{ title: "Serum 30 ml Cilt Bakım", brandName: null, gtin: "8690000000028" }],
    expect: "none",
  },

  // --- Türkçe harfler, kapasite, hat, paket/hediye ve renk (genel kurallar) ---
  {
    id: "photo-turkish-accented-vs-ascii-title",
    family: "mutfak",
    source: "photo",
    request: "Tefal Çelik Şişe Termos",
    catalog: [c("Tefal Celik Sise Termos 500 ml", "Tefal")],
    expect: "exact",
  },
  {
    id: "photo-turkish-ascii-vs-accented-title",
    family: "mutfak",
    source: "photo",
    request: "Tefal Celik Sise Termos",
    catalog: [c("Tefal Çelik Şişe Termos 500 ml", "Tefal")],
    expect: "exact",
  },
  {
    id: "photo-capacity-specified-other-capacity",
    family: "telefon",
    source: "photo",
    request: "Apple iPhone 15 Pro 128 GB",
    catalog: [c("Apple iPhone 15 Pro 256 GB Natürel Titanyum", "Apple")],
    expect: "similar_only",
  },
  {
    id: "photo-capacity-unspecified-matches-any",
    family: "telefon",
    source: "photo",
    request: "Apple iPhone 15 Pro",
    catalog: [c("Apple iPhone 15 Pro 256 GB Natürel Titanyum", "Apple")],
    expect: "exact",
  },
  {
    id: "photo-base-model-vs-higher-line",
    family: "telefon",
    source: "photo",
    request: "Samsung Galaxy S24",
    catalog: [
      c("Samsung Galaxy S24 Ultra 512 GB", "Samsung"),
      c("Samsung Galaxy S24 Plus 256 GB", "Samsung"),
    ],
    expect: "variant_conflict_only",
  },
  {
    id: "photo-bundle-with-accessory-is-the-product",
    family: "klavye",
    source: "photo",
    request: "Logitech K380",
    catalog: [c("Logitech K380 Bluetooth Klavye + Kılıf Hediyeli", "Logitech")],
    expect: "exact",
  },
  {
    id: "text-same-color-exact",
    family: "telefon",
    source: "text",
    request: "xiaomi redmi note 13 mavi",
    brand: "Xiaomi",
    catalog: [c("Xiaomi Redmi Note 13 128 GB Mavi", "Xiaomi")],
    expect: "exact",
  },
  // Fotoğrafta birden çok ürün ayrı adlara bölünür (karar 0357); her ad kendi başına eşleşir.
  {
    id: "photo-multi-first-product-exact",
    family: "klavye",
    source: "photo",
    request: "Logitech MX Keys Mini",
    catalog: [c("Logitech MX Keys Mini Kablosuz Aydınlatmalı Klavye", "Logitech")],
    expect: "exact",
  },
  {
    id: "photo-multi-second-product-similar-only",
    family: "mouse",
    source: "photo",
    request: "Logitech MX Anywhere 3",
    catalog: [
      c("Logitech MX Master 3S Kablosuz Mouse", "Logitech"),
      c("Logitech MX Keys Mini Klavye", "Logitech"),
    ],
    expect: "similar_only",
  },
  {
    id: "text-letter-digit-model-with-turkish-title",
    family: "ev aleti",
    source: "text",
    request: "arçelik rb4120 buzdolabı",
    brand: "Arçelik",
    catalog: [c("Arçelik RB4120 Çift Kapılı Buzdolabı", "Arçelik")],
    expect: "exact",
  },
];
