/**
 * Harici (canlı) ürün sağlayıcı sözleşmesi ve tipleri (docs/decisions/0322, Faz A).
 *
 * Bu dosya saf tiplerdir: DB, Redis, ortam değişkeni ve ağ YOKTUR. Sonuçlar KATALOG VERİSİ DEĞİLDİR
 * (CLAUDE.md kural 3, karar 0102): hiçbir tip kalıcı kayda dönüştürülmek için tasarlanmadı.
 *
 * İki ayrı kimlik uzayı (karıştırılamaz):
 * - `LiveProductId` (`lp_…`): harici ÜRÜNÜN kimliği (sağlayıcının ürün kimliğinden türetilir). Bir ürünün
 *   birçok satıcısı olabilir; satıcıdan bağımsızdır. Katalog `productId` (sayı) ile karışmaz.
 * - `LiveOfferId` (`lo_…`): bir ürünün BİR mağaza teklifinin kimliği (ürün + satıcı [+ adres]). Ürün
 *   kimliği teklif kimliği yerine, teklif kimliği ürün kimliği yerine kullanılamaz (marka tipi).
 */
import { createHash } from "node:crypto";

export const LIVE_PROVIDER_SERPAPI = "serpapi_google_shopping" as const;
/**
 * Sağlayıcı kimliği. İkinci değer YALNIZ tiptir: SearchApi.io adaptörü, bayrağı ve istemcisi YOKTUR ve etkin
 * değildir (karar 0322: SerpApi seçildi, SearchApi.io ileride kullanılabilecek alternatif). Tip burada
 * olduğu için ileride eklenecek adaptör bu sözleşmeyi, orkestrasyonu ve eşleştiriciyi değiştirmeden uygular.
 */
export type LiveProviderId = typeof LIVE_PROVIDER_SERPAPI | "searchapi_google_shopping";

export type LiveProductId = string & { readonly __brand: "LiveProductId" };
export type LiveOfferId = string & { readonly __brand: "LiveOfferId" };

function digest(parts: readonly string[]): string {
  return createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 20);
}

/** Aynı sağlayıcı ürün kimliği her zaman aynı `LiveProductId`yi üretir (saklanmaz; istek ömürlüdür). */
export function liveProductId(provider: LiveProviderId, providerProductId: string): LiveProductId {
  return `lp_${digest(["product", provider, providerProductId])}` as LiveProductId;
}

/** Teklif kimliği ürüne bağlıdır: aynı mağaza farklı üründe farklı teklif kimliği alır. */
export function liveOfferId(
  productId: LiveProductId,
  sellerKey: string,
  discriminator: string = "",
): LiveOfferId {
  return `lo_${digest(["offer", productId, sellerKey, discriminator])}` as LiveOfferId;
}

/** Kimlik üretimi için sıkı mağaza anahtarı: yalnız büyük/küçük harf, aksan ve noktalama katlanır. */
export function strictSellerKey(name: string): string {
  return name
    .toLocaleLowerCase("tr")
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

/**
 * Teklif çözümleme tutamacı (sağlayıcının verdiği tek kullanımlık-benzeri belirteç). SUNUCUYA ÖZGÜDÜR:
 * `JSON.stringify` ve `util.inspect` içeriği asla göstermez; belirteç yalnız sağlayıcı istemcisinin
 * `reveal()` çağrısıyla okunur. Tarayıcıya, günlüğe ve analitiğe gitmez.
 */
export class LiveResolveHandle {
  readonly #params: Readonly<Record<string, string>>;

  constructor(params: Readonly<Record<string, string>>) {
    this.#params = Object.freeze({ ...params });
  }

  /** Yalnız sağlayıcı istemcisi için. */
  reveal(): Readonly<Record<string, string>> {
    return this.#params;
  }

  toJSON(): null {
    return null;
  }

  toString(): string {
    return "LiveResolveHandle";
  }

  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return "LiveResolveHandle{…}";
  }
}

/** `listed` = sağlayıcının listelediği fiyat (mağaza sayfasında doğrulanmış DEĞİL). */
export type LivePriceStatus = "listed" | "missing" | "invalid";

export interface LivePrice {
  /** Kuruş (tamsayı). Yalnız `status === "listed"` iken dolu; kayan nokta yok. */
  kurus: number | null;
  status: LivePriceStatus;
  /** Sağlayıcının gösterdiği metin ("₺1.949,00"), temizlenmiş. */
  text: string | null;
}

export type LiveImageSource = "provider_thumbnail" | "provider_proxy";

/** Görsel adresi YALNIZ beyaz listedeki sağlayıcı adreslerinden gelir. Gösterim kararı sonraki fazdadır. */
export interface LiveImage {
  url: string;
  source: LiveImageSource;
}

/**
 * Liste satırındaki BİR mağaza teklifi. Aynı ürün (`product_id`) birçok satırda farklı satıcı, fiyat ve
 * çözümleme tutamacıyla gelir: her satır ayrı tekliftir (gerçek veride iPhone aramasında 27 satır = 10 ürün).
 */
export interface LiveListedOffer {
  id: LiveOfferId;
  /** Satırın başlığı (satıcının listelediği); ürün başlığından farklı olabilir. */
  title: string;
  /** Listedeki mağaza adı (`source`); yoksa `null` (uydurulmaz). */
  seller: string | null;
  price: LivePrice;
  /** "Genellikle ₺101.999" gibi referans fiyat (sağlayıcı beyanı), kuruş. */
  referencePriceKurus: number | null;
  position: number | null;
  /** Sağlayıcının etiketi ("DÜŞÜK FİYAT"), aynen. */
  promoTag: string | null;
  /** `second_hand_condition` aynen ("yenilenmiş"); yeni ürün için `null`. */
  secondHandCondition: string | null;
  /** Sağlayıcı `extensions` metinleri aynen (kanıt adresi olacak; yorum eklenmez). */
  extensions: string[];
  /** "Yakındaki mağazada" etiketi var mı (yalnız yerel stok olabilir). Metinden deterministik. */
  nearbyStore: boolean;
  image: LiveImage | null;
  /** Google Alışveriş sayfası (mağaza bağlantısı DEĞİLDİR; yalnız etiketli yedek). */
  googlePage: string | null;
  /** Bu teklifin mağaza bağlantısını çözmek için; yoksa `null` (teklif gösterilir, çözümlenemez). */
  handle: LiveResolveHandle | null;
}

/** Harici ÜRÜN (sağlayıcı ürün kimliği); satıcılardan bağımsızdır, teklifleri `offers` içindedir. */
export interface LiveProduct {
  id: LiveProductId;
  provider: LiveProviderId;
  /** Sağlayıcının ürün kimliği (ham). Yalnız sunucuda; kullanıcıya gösterilmez. */
  providerProductId: string;
  /** İlk satırın başlığı. */
  title: string;
  multipleSources: boolean;
  /** İlk görseli olan teklifin görseli (kolaylık); teklif bazlısı `offers[].image`. */
  image: LiveImage | null;
  rating: number | null;
  reviews: number | null;
  /** Listedeki teklifler, sağlayıcı sırasıyla (en az 1). */
  offers: LiveListedOffer[];
}

export interface LiveParseStats {
  /** Sağlayıcının döndüğü satır sayısı. */
  received: number;
  /** Benzersiz ürün sayısı. */
  products: number;
  /** Kabul edilen teklif (satır) sayısı. */
  offers: number;
  dropped: Readonly<Record<string, number>>;
  /** Aşağıdakiler teklifler üzerinden sayılır. */
  withPrice: number;
  withImage: number;
  withHandle: number;
}

export interface LiveSearchPage {
  products: LiveProduct[];
  stats: LiveParseStats;
  meta: {
    /** İstemcinin ölçtüğü toplam süre (ms). */
    wallMs: number;
    /** Sağlayıcının bildirdiği süre (sn); yoksa `null`. */
    providerSeconds: number | null;
    /** Sağlayıcı "sonuç yok" dedi (hata değil). */
    noResults: boolean;
  };
}

export type LiveLinkRejection = "missing" | "unsafe_url" | "not_product_page";

export interface LiveOffer {
  id: LiveOfferId;
  productId: LiveProductId;
  seller: string;
  /** Mağazanın kendi ürün başlığı (varyant/beden içerebilir). */
  title: string | null;
  price: LivePrice;
  shippingText: string | null;
  totalKurus: number | null;
  /**
   * Kampanya öncesi (üstü çizili) fiyat, kuruş. Sağlayıcı vermiyorsa alan yoktur/`null`. SerpApi `immersive`
   * mağaza satırında bu alan yoktur (ham veride ölçüldü); alan, bunu veren sağlayıcı adaptörleri içindir.
   */
  originalPriceKurus?: number | null;
  /** Sağlayıcı açıkça stok yok dedi. Bilinmiyorsa alan yoktur/`null`; "stokta" anlamına GELMEZ. */
  outOfStock?: boolean | null;
  rating: number | null;
  reviews: number | null;
  details: string[];
  /**
   * Kanonik (https, izleme parametresiz) doğrudan mağaza ürün adresi; güvenli ürün sayfası değilse `null`.
   * Hiçbir koşulda Google/kategori/arama adresi buraya girmez ve adres sentezlenmez.
   */
  url: string | null;
  urlHost: string | null;
  urlRejected: LiveLinkRejection | null;
}

export interface LiveVariantGroup {
  title: string;
  options: string[];
}

export interface LiveOfferSet {
  productId: LiveProductId;
  title: string | null;
  brand: string | null;
  priceRangeText: string | null;
  offers: LiveOffer[];
  /** Sağlayıcıda daha fazla satıcı var (bu sayfa tam liste değildir). */
  hasMoreStores: boolean;
  variants: LiveVariantGroup[];
  meta: { wallMs: number; providerSeconds: number | null };
}

export interface LiveResolveRequest {
  productId: LiveProductId;
  handle: LiveResolveHandle;
}

export interface LiveRequestOptions {
  signal?: AbortSignal;
}

export interface ExternalProviderCapabilities {
  /** Fiyatın güven sınıfı: `listed` = sağlayıcı listesi; `verified` = sayfada doğrulanmış. */
  priceTrust: "listed" | "verified";
  /** Görsel kaynağı; gösterim ayrı izin bayraklarına bağlıdır (karar 0322). */
  images: "provider_thumbnail" | "none";
  /** Mağaza bağlantısı liste anında değil, ayrı çözümleme çağrısıyla gelir. */
  resolve: "on_demand" | "in_list";
  /** Google Search Suggestions çubuğu zorunlu mu (Gemini grounding için evet, bu sağlayıcı için hayır). */
  requiresSuggestionsBar: boolean;
}

/**
 * Harici ürün sağlayıcısı. Sağlayıcı yalnız VERİ çeker ve normalize eder: bayrak, bütçe, kişi limiti,
 * `api_usage`, kilit ve gösterim kararları orkestratörün (`service.ts`, Faz B) sorumluluğudur.
 * Gemini grounding bu arayüze ileride uyarlanır; tek orkestrasyon kalır.
 */
export interface ExternalProductProvider {
  /** Organik arama satırları (karar 0342); desteklemeyen sağlayıcıda yoktur. */
  organic?(
    query: string,
    options?: LiveRequestOptions,
  ): Promise<{ title: string; link: string; thumbnail?: string }[]>;
  readonly id: LiveProviderId;
  readonly capabilities: ExternalProviderCapabilities;
  search(query: string, options?: LiveRequestOptions): Promise<LiveSearchPage>;
  resolve(request: LiveResolveRequest, options?: LiveRequestOptions): Promise<LiveOfferSet>;
}
