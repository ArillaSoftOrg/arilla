/**
 * Mobil API sözleşmesi (karar 0345): yalnız TİP. `apps/mobile` bunu `import type` ile alır,
 * `/api/mobile/v1` aynı tipleri üretir. Buraya çalışma zamanı kodu ya da import eklenmez.
 *
 * Fiyat metinleri sunucuda biçimlenir: web ile aynı kurallar, istemcide ikinci bir kural yok.
 */

export interface MobileProduct {
  productId: number;
  slug: string;
  title: string;
  brand: string | null;
  imageUrl: string | null;
  /** "₺1.299", "₺1.299'dan başlayan", "Fiyat mağazada" ... */
  price: string;
  /** Kaynak mağaza (yurt dışı tekliflerde). */
  source: string | null;
  /** "3 mağaza", mağaza adı ya da kur notu. */
  meta: string;
}

export interface MobileOption {
  label: string;
  value: string;
}

export interface MobileQuestion {
  id: string;
  title: string;
  options: MobileOption[];
  multi: boolean;
  allowCustomAnswer: boolean;
  skippable: boolean;
}

export interface MobileChip {
  label: string;
  /** `POST .../actions` gövdesindeki `envelope`; istemci içeriğini yorumlamaz. */
  envelope: unknown;
}

export interface MobileComparisonRow {
  label: string;
  values: (string | null)[];
}

export interface MobileComparison {
  columns: { title: string; price: string | null; slug: string | null }[];
  rows: MobileComparisonRow[];
  notes: string[];
}

export interface MobileLiveCard {
  ref: string;
  title: string;
  priceLine: string;
  badge: string;
  condition: string | null;
  sellers: string;
  note: string | null;
  /** API köküne göreli; `Authorization` ile istenir. */
  imagePath: string | null;
  listing: boolean;
}

export type MobileBlock =
  | { type: "text"; markdown: string }
  | { type: "question"; question: MobileQuestion }
  | {
      type: "products";
      heading: string | null;
      products: MobileProduct[];
      /** Web'deki sonuç görünümü: güncel arama `preview`, sonrasında mesaj olan arama `compact`; yoksa ızgara. */
      layout?: "preview" | "compact";
    }
  | { type: "timeline"; summary: string; steps: { label: string; failed: boolean }[] }
  | { type: "sources"; sources: { publisher: string; title: string; url: string }[] }
  | { type: "notes"; lines: string[] }
  | { type: "comparison"; comparison: MobileComparison }
  | { type: "chips"; chips: MobileChip[] }
  | { type: "live"; note: string; cards: MobileLiveCard[] }
  | {
      type: "linkSource";
      site: string;
      title: string | null;
      price: string | null;
      offerId: number | null;
    }
  | { type: "pending"; reason: "link" | "research" }
  | {
      type: "failed";
      title: string;
      description: string;
      /** Yeniden aranabilen katalog araması (karar 0390): aramayı taşıyan mesajın sırası. */
      retry?: { seq: number };
    };

export type MobileMessage =
  | {
      id: number;
      seq: number;
      role: "user";
      text: string;
      /** API köküne göreli; `Authorization` ile istenir. */
      imagePath: string | null;
    }
  | { id: number; seq: number; role: "assistant"; blocks: MobileBlock[] };

export interface MobileConversation {
  id: string;
  title: string;
  awaitingReply: boolean;
  messages: MobileMessage[];
}

export interface MobileChatSummary {
  id: string;
  title: string;
  lastMessageAt: string;
  imageUrl: string | null;
}

export interface MobileConfig {
  /** Sunucunun desteklediği en düşük uygulama sürümü. */
  minVersion: string;
  chat: boolean;
  image: boolean;
  link: boolean;
  sse: boolean;
  /** Sohbet yeniden adlandırma ve silme uçları var (karar 0350). Eski sunucuda alan yoktur. */
  chatManage?: boolean;
  /** Hesap, izin, kullanım ve bildirim uçları var (karar 0350). Eski sunucuda alan yoktur. */
  settings?: boolean;
}

export type MobileConsentKind =
  | "personalization"
  | "publicDiscovery"
  | "marketingEmail"
  | "adultDeclaration"
  | "aiChat";

/** Ayar ekranlarının tek okuması (`me/settings`). */
export interface MobileSettings {
  consents: Record<Exclude<MobileConsentKind, "adultDeclaration" | "aiChat">, boolean>;
  /** Önerileri belirleyen kategoriler; kişiselleştirme kapalıysa boş. */
  interests: string[];
  /** Sohbet mesajı hakkı; sayaç okunamazsa `null`. */
  usage:
    | { window: "hour" | "day" | "week" | "month"; used: number; limit: number; resetsAt: string }[]
    | null;
  /** Etkin fiyat ve stok alarmları (e-posta ile bir kez haber verir). */
  alerts: { id: number; slug: string; title: string; detail: string }[];
  account: { createdAt: string; methods: ("google" | "apple" | "phone" | "password")[] };
}

export interface MobileUser {
  id: number;
  email: string | null;
  displayName: string | null;
  avatarUrl: string | null;
}

export interface MobileMe {
  user: MobileUser;
  chatImageConsent: boolean;
  /** Güncel metin sürümüne verilmiş yapay zekâ izni (karar 0403). */
  aiConsent: boolean;
  /** Hesapta Apple kimliği var: silerken Apple token iptali istenir. */
  appleLinked: boolean;
}

export type MobileSendStatus =
  | "queued"
  | "duplicate"
  | "busy"
  | "rate_limited"
  | "conversation_full"
  | "image_limit"
  | "consent_required"
  | "invalid_input"
  | "invalid_type"
  | "too_large"
  | "unprocessable"
  | "invalid_option"
  | "not_found"
  | "unavailable"
  | "error";

export interface MobileGuestResult {
  question: MobileQuestion | null;
  answers: string[];
  text: string | null;
  products: MobileProduct[];
  /** Sonraki adım için aynen geri gönderilir; seçeneğin `value`su buna eklenir. */
  steps: string[];
  skipStep: string | null;
}

export interface MobileDiscover {
  sections: { key: string; title: string; products: MobileProduct[] }[];
}

export interface MobileTrend {
  slug: string;
  title: string;
  description: string;
  imageUrl: string | null;
}

export interface MobileTrendDetail {
  trend: MobileTrend;
  products: MobileProduct[];
}

export interface MobileLibrary {
  /** Kullanıcının elle kaydettikleri (web `/kaydettiklerim`); yalnız ilk sayfada dolu. */
  saved: MobileProduct[];
  consent: boolean;
  nextCursor: string | null;
  products: MobileProduct[];
}

export interface MobileOffer {
  offerId: number;
  merchant: string;
  price: string;
  inStock: boolean;
}

export interface MobileProductDetail {
  product: MobileProduct;
  images: string[];
  offers: MobileOffer[];
  updatedAt: string | null;
  alternatives: MobileProduct[];
  webPath: string;
}

export interface MobileError {
  error: string;
  message?: string;
}

/** Hesabım lig kartı (`me/league`, karar 0381). Kapalıysa `league: null`. */
export interface MobileLeague {
  league: {
    name: string;
    lp: number;
    /** Yükselme eşiği; en üst ligde koruma eşiği. */
    targetLp: number;
    activeDays: number;
    targetDays: number | null;
    status: string;
    note: string | null;
    weekEndsAt: string;
  } | null;
  /** ManiPuan bakiyesi; kapalıysa `null`. */
  points?: number | null;
  /** ManiPuan aciksa 18+ beyani verildi mi (karar 0403); kapaliysa ya da eski sunucuda yoktur. */
  adult?: boolean;
}
