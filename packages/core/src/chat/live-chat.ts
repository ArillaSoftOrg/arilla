/**
 * Sohbette canlı (harici) ürün araştırması (docs/decisions/0322, Faz C-2). KULLANICI AÇIKÇA İSTEDİĞİNDE çalışır;
 * katalog yetersizliğinden genel otomatik tetikleme YOKTUR (ölçüm: `docs/decisions/0322`, "Faz C-1 tamamlama"). Dar istisna: karar 0357
 * (`live-auto.ts`, `CHAT_EXTERNAL_AUTO`): yalnız güvenilir biçimde tanımlanmış ürün katalogda bulunamadığında.
 *
 * Bu modül yalnız ince bir yapıştırıcıdır; iş mantığı yeniden yazılmaz:
 * - sağlayıcı, kota koruması, bütçe, kilit, `api_usage`: `web-search/live-service.ts` (`searchLive`, `resolveLive`);
 * - ürün uygunluğu ve bütçe: `web-search/live-fit.ts`; mağaza eşleşmesi ve varyant: `live-match.ts`;
 * - kullanım kararı: `live-decision.ts` (`user_request`, sohbet başına tavan, aynı istek tekrarı).
 * Model ÇAĞRILMAZ: ne Gemini ne başka bir model (CLAUDE.md kural 1); niyet zaten sohbetin güncel niyetidir.
 *
 * Saklama (CLAUDE.md kural 3 istisnası, karar 0102, ADR 0322 madde 10): harici sonuç KATALOG VERİSİ DEĞİLDİR ve
 * veritabanına YAZILMAZ. `chat_message.payload` yalnız opak referansları ve durumu taşır (içerik yok). Başlık, fiyat
 * ve çözümleme tutamacı yalnız kısa ömürlü OTURUM deposundadır (Redis, TTL; sohbet ve kullanıcıya bağlı). Süre
 * dolunca kartlar "süresi doldu" ile gösterilir, yeniden arama kullanıcı kararıdır. Oturum deposu karar bekliyor
 * (ADR 0322 "Faz C-2 karar bekleyenler"); bayrak kapalıyken hiçbir şey yazılmaz.
 *
 * Kimlik ayrımı: harici ürün referansı `lr_…`dır; katalog `productId` (sayı) ile karışamaz. Harici ürün kataloğa,
 * karşılaştırmaya (sayısal kimlik ister) ve danışmana GİRMEZ; `LIVE_CHAT_CAPABILITIES` bunu arayüze bildirir.
 */
import { createHash, randomBytes } from "node:crypto";
import type { Database } from "@arilla/db";
import { recordExternalClick } from "../attribution/record-external-click.ts";
import { getRedis, isRedisUnavailableError } from "../redis/client.ts";
import { budgetBoundsTl, parseBudget } from "../search/budget.ts";
import { normalizeQueryText } from "../search/normalize.ts";
import { contradictsColor, relevanceMode } from "../search/relevance/relevance.ts";
import { type LiveCondition, liveCondition } from "../web-search/live-condition.ts";
import { isLiveShoppingEnabled } from "../web-search/live-config.ts";
import { decideLiveSearch } from "../web-search/live-decision.ts";
import { fitLiveProducts, type LiveFitVerdict } from "../web-search/live-fit.ts";
import { type LiveMatchWarning, matchLiveOffer } from "../web-search/live-match.ts";
import {
  type LiveDeps,
  type LiveStatus,
  resolveLive,
  searchLive,
} from "../web-search/live-service.ts";
import {
  type LiveListedOffer,
  type LiveOffer,
  type LiveOfferId,
  type LiveProduct,
  type LiveProductId,
  LiveResolveHandle,
} from "../web-search/live-types.ts";
import { asciiFold, extractFeatures } from "../web-search/query.ts";
import { safeGet } from "../web-search/safe-fetch.ts";
import {
  isSecondHandEnabledFor,
  LISTING_THUMB_HOSTS,
  listingThumbnail,
} from "../web-search/secondhand.ts";
import { looksLikeProductPage, toSafePublicUrl } from "../web-search/url-safety.ts";
import type { SearchIntent } from "./contract.ts";
import type { ShownProduct } from "./listing-reference.ts";
import { intentSearchText } from "./search-adapter.ts";

type Env = Readonly<Record<string, string | undefined>>;

// ---------------------------------------------------------------------------
// Bayraklar ve sözleşme
// ---------------------------------------------------------------------------

/**
 * Sohbet yönlendirmesi bayrağı (varsayılan KAPALI). Açık olsa bile canlı arama ayrıca `LIVE_SHOPPING_ENABLED` +
 * anahtar (+ üretimde `LIVE_SHOPPING_LEGAL_APPROVED`) ister; sağlayıcı kapıları burada gevşetilmez.
 */
export function isChatLiveEnabled(env: Env = process.env): boolean {
  return env.CHAT_LIVE_SEARCH?.trim().toLowerCase() === "on";
}

/**
 * Mağaza bağlantısının kullanıcıya verilmesi (varsayılan KAPALI). Kural 8 (her dış çıkış `click` kaydı) ve
 * `click.offer_id NOT NULL` kısıtı bu harici teklifler için karşılanamıyor; 0102 istisnası yalnız Google Search
 * grounding sonuçlarına yazılmıştır. Karar verilene dek bağlantı verilmez ve sağlayıcıya çözümleme çağrısı YAPILMAZ
 * (kredi harcanmaz).
 */
export function isChatLiveOutboundEnabled(env: Env = process.env): boolean {
  return env.CHAT_LIVE_OUTBOUND?.trim().toLowerCase() === "on";
}

/**
 * Ürün görseli gösterimi (varsayılan KAPALI; karar 0326). Görsel hakkı ve üçüncü taraf alan adı AYRI karardır: bayrak yalnız
 * `CHAT_LIVE_IMAGES=on` ve hukuk onayı bayrağı (`LIVE_SHOPPING_LEGAL_APPROVED`) birlikte doğruysa açılır; bu kod hukuk
 * bayrağını ASLA değiştirmez. Görsel tarayıcıya sağlayıcı adresiyle DEĞİL, sunucu aktarımıyla (`fetchLiveChatImage`) gider.
 */
export function isChatLiveImagesEnabled(env: Env = process.env): boolean {
  return env.CHAT_LIVE_IMAGES?.trim().toLowerCase() === "on" && isLiveShoppingDisclosed(env);
}

/** Aydınlatma metni özelliğin hukuk onayıyla birlikte yayımlanır (`research.ts` `isResearchDisclosed` deseni). */
export function isLiveShoppingDisclosed(env: Env = process.env): boolean {
  return env.LIVE_SHOPPING_LEGAL_APPROVED?.trim() === "true";
}

/**
 * Kullanıcı izin listesi (`CHAT_LIVE_USERS`, virgülle ayrılmış kullanıcı kimlikleri; karar 0302'deki `CHAT_ADVISOR_USERS`
 * deseni). Liste yoksa/boşsa HİÇ KİMSE: bayrak tek başına kimseye açmaz (fail-closed). `*` = herkes; yalnız ekip pilotu
 * ve hukuki onaydan sonra, ayrı onayla kullanılır. İlk canlı test yalnız yetkili ekip hesaplarının kimlikleriyle açılır.
 */
export function isChatLiveUserAllowed(userId: number, env: Env = process.env): boolean {
  const list = (env.CHAT_LIVE_USERS ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return list.includes("*") || list.includes(String(userId));
}

/** Sohbet bayrağı VE kullanıcı izni: canlı arama, takip ve mağaza çıkışının ortak kapısı. */
export function isChatLiveEnabledFor(userId: number, env: Env = process.env): boolean {
  return isChatLiveEnabled(env) && isChatLiveUserAllowed(userId, env);
}

/** Karar 0344: bu hesap internet ürün aramasını şu an GERÇEKTEN kullanabilir mi (sohbet kapısı + sağlayıcı kapısı). */
export function canSearchLiveProducts(userId: number, env: Env = process.env): boolean {
  return isChatLiveEnabledFor(userId, env) && isLiveShoppingEnabled(env);
}

/** Bu aşamada harici ürünle YAPILABİLENLER. Tamamlanmayan işlevler arayüzde çalışıyor gibi sunulmaz. */
export const LIVE_CHAT_CAPABILITIES = {
  /**
   * Metinle karşılaştırma ("ilk ikisini karşılaştır"; harici-harici ve katalog-harici): `live-followup.ts`. Katalog KARTI
   * düğmesi (`compare` aksiyonu) sayısal katalog kimliği ister ve harici kartlarda YOK.
   */
  compare: true,
  /** Renk/bütçe süzgeci ("siyah olanları göster", "3000 TL altında olsun"): yeni arama YOK. */
  filter: true,
  /** Modelsiz dürüst fiyat özeti ("hangisini almalıyım"). */
  advice: true,
  /** Benzerleri: katalog benzerlik kenarları (`similarity_edge`) harici ürünlerde YOK. */
  similar: false,
  /**
   * Yapay zekâ değerlendirmesi (`live-advisor.ts`) çalışma zamanı bayrağına bağlıdır (`CHAT_LIVE_ADVISOR`, varsayılan
   * KAPALI, karar 0324 önerisi); bu sabit statik yeteneği değil, kodun varlığını söyler: arayüz bayrağa bakar.
   */
  advisorAvailableByFlag: true,
  /** Mağaza bağlantısı tıklama anında çözülür. */
  resolveOnClick: true,
} as const;

export const LIVE_CHAT_MAX_CARDS = 8;
/** Bir sohbette en çok bu kadar canlı arama (kullanıcı istekli); `decideLiveSearch` tavanı. */
export const LIVE_CHAT_CONVERSATION_CAP = 3;
const DEFAULT_TTL_SECONDS = 30 * 60;
/** Geçici ürün verisinin MUTLAK üst sınırı (karar 0323): oluşturulmadan 30 dk sonra hiçbir kayıt kalmaz. */
const MAX_TTL_SECONDS = 30 * 60;
/** Çıkış jetonu ömrü; ürün kaydının kalan ömründen uzun olamaz. */
export const LIVE_EXIT_TTL_SECONDS = 10 * 60;

export function liveChatTtlSeconds(env: Env = process.env): number {
  const raw = Number(env.CHAT_LIVE_TTL_SECONDS);
  if (!Number.isInteger(raw) || raw < 60) return DEFAULT_TTL_SECONDS;
  return Math.min(raw, MAX_TTL_SECONDS);
}

// ---------------------------------------------------------------------------
// Talep tespiti (deterministik; model yok)
// ---------------------------------------------------------------------------

const fold = (text: string): string => asciiFold(text).replace(/\s+/g, " ").trim();

const LIVE_WHERE =
  /(?<![a-z0-9])(internet\p{L}*|web\p{L}*|baska magaza\p{L}*|diger magaza\p{L}*|magaza\p{L}* disinda|katalog disi\p{L}*|katalogda olmayan\p{L}*)(?![a-z0-9])/u;
const LIVE_VERB =
  /(?<![a-z0-9])(ara|arar|arasana|arayin|arayabilir\p{L}*|aratir\p{L}*|arama|arastir\p{L}*|bak|bakar|bakabilir\p{L}*|bul|bulur|bulabilir\p{L}*|listele\p{L}*|goster\p{L}*|tara|tarar|tarayabilir\p{L}*|kontrol et\p{L}*)(?![a-z0-9])/u;
/** Yorum/inceleme/test araştırması başka bir akıştır (Perplexity araştırma); bu modül onu ele geçirmez. */
const REVIEW_INTENT =
  /(?<![a-z0-9])(inceleme\p{L}*|yorum\p{L}*|review\p{L}*|deneyim\p{L}*|test\p{L}*|karsilastirma\p{L}*|hakkinda|nasil)(?![a-z0-9])/u;

/**
 * Kullanıcı açıkça "internetten/başka mağazalarda ürün ara" diyor mu. Üç koşul birlikte: yer sözü, arama fiili ve
 * yorum/inceleme niyeti OLMAMASI. Belirsiz ifade ("internet nasıl") eşleşmez; kullanıcı yanlışlıkla canlı krediye
 * girmez.
 */
export function asksLiveProductSearch(text: string): boolean {
  const folded = fold(text);
  if (folded.length < 6 || folded.length > 300) return false;
  return LIVE_WHERE.test(folded) && LIVE_VERB.test(folded) && !REVIEW_INTENT.test(folded);
}

// ---------------------------------------------------------------------------
// Mesajın kendisinden ürün ve bütçe (model yok)
// ---------------------------------------------------------------------------

/** Talep cümlesinin ürün OLMAYAN sözcükleri: yer, arama fiili ve dolgu. Ürün adı olabilecek sözcük (su, et, ...) yok. */
const NON_PRODUCT_TOKEN =
  /^(internet\p{L}*|web\p{L}*|baska|diger|magaza\p{L}*|katalog\p{L}*|disi|disinda|olmayan|ara|arar|arasana|arayin|arayabilir\p{L}*|aratir\p{L}*|arama|arastir\p{L}*|bak|bakar|bakabilir\p{L}*|bul|bulur|bulabilir\p{L}*|listele\p{L}*|goster\p{L}*|tara|tarar|tarayabilir\p{L}*|kontrol|eder|edebilir\p{L}*|de|da|tekrar|lutfen|bir|bana|bunu|sunu|urun|urunu|urunleri|urunler|icin|ve|mi|mu|misin|musun|yapar|yap)$/u;
const REFINEMENT_FILLER = /^(olan|olani|olanlar|olanlari|olsun|olmali)$/u;

/**
 * Türkçe kesme işaretli çekim ekleri (katlanmış, küçük harf): "iPhone 15'i", "S24'ün", "iPhone'u", "15'e".
 * Yalnız BU ekler atılır; "L'Oréal", "Levi's" gibi marka yazımları bozulmaz.
 */
const TURKISH_CASE_SUFFIXES: ReadonlySet<string> = new Set([
  "i",
  "u",
  "in",
  "un",
  "nin",
  "nun",
  "ni",
  "nu",
  "yi",
  "yu",
  "e",
  "a",
  "ye",
  "ya",
  "de",
  "da",
  "te",
  "ta",
  "den",
  "dan",
  "ten",
  "tan",
  "le",
  "la",
  "yle",
  "yla",
  "ile",
  "ler",
  "lar",
  "leri",
  "lari",
  "lerin",
  "larin",
  "lere",
  "lara",
  "lerde",
  "larda",
  "lerden",
  "lardan",
  "si",
  "su",
  "ki",
  "li",
  "lu",
  "im",
  "imiz",
  "iniz",
  "m",
  "n",
]);
const APOSTROPHE_SUFFIX = /([\p{L}\p{N}])['’ʼ`´′‘]([\p{L}]+)/gu;

/** "iPhone 15'i internette de ara" -> "iPhone 15 internette de ara" (kesme işareti + çekim eki atılır). */
export function stripApostropheSuffixes(text: string): string {
  return text.replace(APOSTROPHE_SUFFIX, (whole, before: string, suffix: string) =>
    TURKISH_CASE_SUFFIXES.has(asciiFold(suffix).toLowerCase()) ? before : whole,
  );
}

export interface LiveRequestText {
  /** Mesajdaki yeni ürün metni; boşsa ürün yoktur (bağlamdan alınır). */
  product: string;
  /** Mesaj yalnız bağlamı daraltıyor ("internette siyah olanı ara"): ürün adı değil, renk gibi niteleyici. */
  refinement: string;
  priceMinTl: number | null;
  priceMaxTl: number | null;
}

/**
 * "İnternette iPhone 17 ara" -> ürün "iphone 17"; "İnternetten 3000 TL altı kulaklık araştır" -> ürün "kulaklık",
 * bütçe ≤ 3000; "internette de ara" -> ürün yok. Bütçe için tüm arama yollarının paylaştığı ortak ayrıştırıcı
 * (`parseBudget`) kullanılır. Saf ve deterministik; modele gitmez.
 */
export function parseLiveRequestText(text: string): LiveRequestText {
  // Ortak bütçe ayrıştırıcı (`search/budget.ts`): fiyat ifadesi eklerinin tamamıyla tüketilir, ürün adı bire bir kalır.
  const budget = parseBudget(normalizeQueryText(stripApostropheSuffixes(text)));
  const norm = budget.text;
  const { minTl: priceMinTl, maxTl: priceMaxTl } = budgetBoundsTl(budget);
  const kept = norm
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token !== "" && !NON_PRODUCT_TOKEN.test(asciiFold(token)));
  const meaningful = kept.filter((token) => !REFINEMENT_FILLER.test(asciiFold(token)));
  const onlyColors =
    meaningful.length > 0 && meaningful.every((token) => extractFeatures(token).colors.length > 0);
  return {
    product: onlyColors ? "" : meaningful.join(" "),
    refinement: onlyColors ? meaningful.join(" ") : "",
    priceMinTl,
    priceMaxTl,
  };
}

// ---------------------------------------------------------------------------
// Oturum deposu (kısa ömürlü; veritabanı DEĞİL)
// ---------------------------------------------------------------------------

export interface LiveSessionStore {
  put(key: string, value: string, ttlSeconds: number): Promise<void>;
  get(key: string): Promise<string | null>;
  /** Okur ve AYNI işlemde siler (tek kullanımlık çıkış jetonu). */
  take(key: string): Promise<string | null>;
  /** Sohbetin tüm geçici kayıtlarını (ürün, çözümleme, jeton) siler; silinen anahtar sayısı. */
  purge(conversationId: string): Promise<number>;
}

/** Redis oturum deposu. Redis erişilemezse başarı taklit edilmez: `put` fırlatır, `get` `null` döner. */
export function redisLiveSessionStore(
  client: () => {
    set(key: string, value: string, mode: "EX", ttl: number): Promise<unknown>;
    get(key: string): Promise<string | null>;
    getdel(key: string): Promise<string | null>;
    scan(
      cursor: string,
      match: "MATCH",
      pattern: string,
      count: "COUNT",
      n: number,
    ): Promise<[string, string[]]>;
    del(...keys: string[]): Promise<number>;
  },
): LiveSessionStore {
  return {
    async put(key, value, ttlSeconds) {
      await client().set(key, value, "EX", Math.min(ttlSeconds, MAX_TTL_SECONDS));
    },
    async get(key) {
      try {
        return await client().get(key);
      } catch (error) {
        if (isRedisUnavailableError(error)) return null;
        throw error;
      }
    },
    async take(key) {
      try {
        return await client().getdel(key);
      } catch (error) {
        if (isRedisUnavailableError(error)) return null;
        throw error;
      }
    },
    async purge(conversationId) {
      // UUID dışı değer anahtar deseni olarak kullanılmaz (genişletme/enjeksiyon yok).
      if (!UUID_RE.test(conversationId)) return 0;
      const redis = client();
      let removed = 0;
      // `extauto:p|l|k` = otomatik dış aramanın sonuç, mesaj kilidi ve istek kilidi kayıtları
      // (`live-auto.ts`). Sayaçlar (`extauto:cnt:*`) içerik taşımaz ve kota için kalır.
      for (const pattern of [`chatlive:${conversationId}:*`, `extauto:[plk]:${conversationId}:*`]) {
        let cursor = "0";
        do {
          const [next, keys] = await redis.scan(cursor, "MATCH", pattern, "COUNT", 200);
          cursor = next;
          if (keys.length > 0) removed += await redis.del(...keys);
        } while (cursor !== "0");
      }
      return removed;
    },
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Sohbet/hesap silinince ilgili geçici verileri (ürün kaydı, çözümleme, çıkış jetonları) siler. En iyi çaba:
 * Redis erişilemezse hata fırlatmaz (kayıtlar en geç 30 dk sonra TTL ile kendiliğinden gider) ve KALAN sayıyı
 * döndürmez. Silme akışını (hesap silme, saklama temizliği) ASLA bozmaz.
 */
export async function purgeLiveSessions(
  conversationIds: readonly string[],
  store: LiveSessionStore = defaultLiveSessionStore(),
): Promise<number> {
  let removed = 0;
  for (const id of conversationIds) {
    try {
      removed += await store.purge(id);
    } catch (error) {
      console.warn("[chat-live] purge failed", error instanceof Error ? error.name : "unknown");
    }
  }
  return removed;
}

/** Varsayılan oturum deposu: paylaşılan Redis bağlantısı (süreç başına tek). */
export const defaultLiveSessionStore = (): LiveSessionStore => redisLiveSessionStore(getRedis);

export const storeKey = (conversationId: string, ref: string, suffix: string): string =>
  `chatlive:${conversationId}:${ref}:${suffix}`;

// ---------------------------------------------------------------------------
// Kartlar ve yük
// ---------------------------------------------------------------------------

/** Harici ürün kartı: katalog kartıyla AYNI alanlar kullanıcıya gösterilir ama kimlik ve kaynak AYRIDIR. */
export interface LiveChatCard {
  /** `lr_…`: sohbet içinde geçerli opak referans. Katalog `productId` DEĞİLDİR. */
  ref: string;
  source: "live_web";
  title: string;
  /** Uygun tekliflerin mağazaları (en çok 4), EN DÜŞÜK FİYATLI TEKLİFİN mağazası ilk sırada, sonra fiyata göre artan. */
  sellers: string[];
  offerCount: number;
  /** Uygun tekliflerin en düşüğü, kuruş. `null` = fiyat doğrulanamıyor. */
  priceKurus: number | null;
  /**
   * `priceKurus` fiyatını veren teklifin mağazası; "Mağaza bağlantısını getir" varsayılan olarak bu teklifi çözer, yani
   * kartta gösterilen fiyat ve mağaza ile yönlendirilen teklif aynıdır. Mağaza adı yoksa `null`.
   */
  priceSeller?: string | null;
  /** Fiyatı veren teklifin durumu: `refurbished` / `second_hand`; yeni ya da bilinmiyorsa `null` (karar 0322 eki). */
  condition?: LiveCondition | null;
  /** Fiyat güveni: sağlayıcı listesi; mağaza sayfasında doğrulanmış DEĞİL. */
  priceTrust: "listed";
  fit: LiveFitVerdict;
  /** Kullanıcıya gösterilecek kısa uyarı ("Tür doğrulanamadı"); yoksa `null`. */
  note: string | null;
  /** Aynı kökenli görsel yolu (`/api/sohbet/<sohbet>/canli-gorsel/<ref>`); yalnız `CHAT_LIVE_IMAGES` açıkken (karar 0326). */
  imageSrc?: string;
  /** İkinci el ilan kartı (karar 0342): ilan sitesi adı. */
  listing?: { platform: string };
}

/** Sohbet mesajına yazılan yük: yalnız durum ve opak referanslar (içerik yok, ≤ 4096 B). */
export interface ChatLivePayload {
  v: 1;
  /** İkinci el ilan araması (karar 0342); yoksa alışveriş araması. */
  kind?: "secondhand";
  requestKey: string;
  status: LiveChatStatus;
  /** Arama metni (kullanıcının zaten yazdığı niyet; ≤ 120). */
  query: string;
  refs: string[];
  /** Uygunluk sonrası gösterilen / sağlayıcının döndürdüğü ürün sayısı. */
  shown: number;
  found: number;
  /** Oturum deposunda tutulma süresinin bitişi (ISO); kartlar bundan sonra "süresi doldu" olur. */
  expiresAt: string | null;
  /** `filtered`: sonuç görünümünün renk/bütçe süzgeçli alt kümesi (yeni arama DEĞİL). Yoksa asıl arama sonucu. */
  view?: "results" | "filtered";
  /** Birikmiş süzgeç (yalnız `filtered`). */
  filter?: ChatLiveFilter;
  /** Takip mesajı bloğu (karşılaştırma/değerlendirme/başarısız süzgeç): içerik oturum kaydındadır, burada yalnız referans. */
  follow?: ChatLiveFollow;
  /**
   * Model/nesil/varyantı sorgudan farklı "alternatif" ürünlerin referansları (karar 0322 eki). Ana sonuçta gösterilmez;
   * kullanıcı "alternatif modelleri göster" derse sağlayıcıya GİDİLMEDEN oturumdan okunur.
   */
  alt?: string[];
}

export interface ChatLiveFilter {
  colors: string[];
  minTl: number | null;
  maxTl: number | null;
}

export const LIVE_FOLLOW_KINDS = ["compare", "advice", "filter"] as const;
export type LiveFollowKind = (typeof LIVE_FOLLOW_KINDS)[number];
export const LIVE_FOLLOW_OUTCOMES = [
  "ok",
  "expired",
  "need_refs",
  "no_catalog",
  "out_of_range",
  "too_many",
  "empty",
] as const;
export type LiveFollowOutcome = (typeof LIVE_FOLLOW_OUTCOMES)[number];

export interface ChatLiveFollow {
  kind: LiveFollowKind;
  outcome: LiveFollowOutcome;
  /** Oturum kaydı kimliği (karşılaştırma/değerlendirme içeriği); yoksa `null`. */
  entry: string | null;
  /** İlgili harici referanslar. */
  refs: string[];
  /** İlgili KATALOG ürün kimlikleri (gerçek `product.id`; harici ürüne kimlik verilmez). */
  catalogIds: number[];
  focus?: "price" | "choice";
  /** Yapay zekâ değerlendirmesi: `done` doğrulanmış çıktı var; `unavailable` istendi ama yok (kapalı/tavan/hata/reddedildi). Yoksa istenmedi. */
  ai?: "done" | "unavailable";
}

export type LiveChatStatus =
  | "ok"
  | "empty"
  | "no_context"
  | "already_requested"
  | "conversation_cap"
  | "disabled"
  | "plan_blocked"
  | "limited"
  | "busy"
  | "unavailable"
  | "error";

const STATUS_VALUES: readonly LiveChatStatus[] = [
  "ok",
  "empty",
  "no_context",
  "already_requested",
  "conversation_cap",
  "disabled",
  "plan_blocked",
  "limited",
  "busy",
  "unavailable",
  "error",
];

const REF_RE = /^lr_[0-9a-f]{20}$/;

/** Saklanan yükü katı biçimde okur; tanımsız alan/tip `null`. */
export function parseChatLivePayload(raw: unknown): ChatLivePayload | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1 || typeof r.requestKey !== "string" || !/^[0-9a-f]{16}$/.test(r.requestKey)) {
    return null;
  }
  if (!STATUS_VALUES.includes(r.status as LiveChatStatus)) return null;
  if (typeof r.query !== "string" || r.query.length > 120) return null;
  if (!Array.isArray(r.refs) || r.refs.length > LIVE_CHAT_MAX_CARDS) return null;
  if (!r.refs.every((x): x is string => typeof x === "string" && REF_RE.test(x))) return null;
  if (!Number.isSafeInteger(r.shown) || !Number.isSafeInteger(r.found)) return null;
  const expiresAt = typeof r.expiresAt === "string" && !Number.isNaN(Date.parse(r.expiresAt));
  const view = r.view === "filtered" || r.view === "results" ? r.view : undefined;
  const filter = parseLiveFilter(r.filter);
  const follow = parseLiveFollow(r.follow);
  const alt =
    Array.isArray(r.alt) &&
    r.alt.length <= LIVE_CHAT_MAX_CARDS &&
    r.alt.every((x): x is string => typeof x === "string" && REF_RE.test(x))
      ? [...r.alt]
      : null;
  if (r.alt !== undefined && alt === null) return null;
  // Biçimsiz isteğe bağlı alan sessizce atılmaz: tüm yük geçersiz sayılır.
  if (r.view !== undefined && view === undefined) return null;
  if (r.filter !== undefined && filter === null) return null;
  if (r.follow !== undefined && follow === null) return null;
  return {
    v: 1,
    ...(r.kind === "secondhand" ? { kind: "secondhand" as const } : {}),
    requestKey: r.requestKey,
    status: r.status as LiveChatStatus,
    query: r.query,
    refs: [...r.refs],
    shown: r.shown as number,
    found: r.found as number,
    expiresAt: expiresAt ? (r.expiresAt as string) : null,
    ...(view ? { view } : {}),
    ...(filter ? { filter } : {}),
    ...(follow ? { follow } : {}),
    ...(alt && alt.length > 0 ? { alt } : {}),
  };
}

function parseLiveFilter(raw: unknown): ChatLiveFilter | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const colors = r.colors;
  if (!Array.isArray(colors) || colors.length > 4) return null;
  if (!colors.every((c): c is string => typeof c === "string" && /^[a-z ]{2,20}$/.test(c)))
    return null;
  const tl = (v: unknown): number | null | undefined =>
    v === null
      ? null
      : Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= 10_000_000
        ? (v as number)
        : undefined;
  const minTl = tl(r.minTl);
  const maxTl = tl(r.maxTl);
  if (minTl === undefined || maxTl === undefined) return null;
  return { colors: [...colors], minTl, maxTl };
}

function parseLiveFollow(raw: unknown): ChatLiveFollow | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (!(LIVE_FOLLOW_KINDS as readonly unknown[]).includes(r.kind)) return null;
  if (!(LIVE_FOLLOW_OUTCOMES as readonly unknown[]).includes(r.outcome)) return null;
  if (r.entry !== null && !(typeof r.entry === "string" && /^[0-9a-f]{12}$/.test(r.entry)))
    return null;
  if (!Array.isArray(r.refs) || r.refs.length > LIVE_CHAT_MAX_CARDS) return null;
  if (!r.refs.every((x): x is string => typeof x === "string" && REF_RE.test(x))) return null;
  if (!Array.isArray(r.catalogIds) || r.catalogIds.length > 3) return null;
  if (!r.catalogIds.every((x): x is number => Number.isSafeInteger(x) && (x as number) > 0))
    return null;
  if (r.focus !== undefined && r.focus !== "price" && r.focus !== "choice") return null;
  if (r.ai !== undefined && r.ai !== "done" && r.ai !== "unavailable") return null;
  return {
    kind: r.kind as LiveFollowKind,
    outcome: r.outcome as LiveFollowOutcome,
    entry: r.entry as string | null,
    refs: [...r.refs],
    catalogIds: [...r.catalogIds],
    ...(r.focus ? { focus: r.focus as "price" | "choice" } : {}),
    ...(r.ai ? { ai: r.ai as "done" | "unavailable" } : {}),
  };
}

/** Katalog ürünlerinden AYRI kimlik: sohbet + sağlayıcı ürün kimliğinden türetilir. */
export function liveChatRef(conversationId: string, productId: LiveProductId): string {
  const digest = createHash("sha256").update(`${conversationId}\n${productId}`).digest("hex");
  return `lr_${digest.slice(0, 20)}`;
}

export const isLiveChatRef = (value: unknown): value is string =>
  typeof value === "string" && REF_RE.test(value);

/** Aynı sorgu + bütçe aynı anahtarı üretir (tekrarlı kredi harcamasını önler). */
export function liveRequestKey(
  queryText: string,
  minTl: number | null,
  maxTl: number | null,
): string {
  return createHash("sha256")
    .update(`${fold(queryText)}\n${minTl ?? ""}\n${maxTl ?? ""}`)
    .digest("hex")
    .slice(0, 16);
}

// ---------------------------------------------------------------------------
// Kullanıcıya dürüst metinler
// ---------------------------------------------------------------------------

/** Alternatif model notu (ürün adı/fiyat içermez; mesaj veritabanına yazılır). */
export function alternativesNote(
  status: LiveChatStatus,
  alt: readonly string[] | undefined,
): string {
  const n = alt?.length ?? 0;
  if (n === 0) return "";
  if (status === "ok") {
    return ` Aradığın modelden farklı ${n} model ya da varyant da buldum; ayrı tuttum. Görmek istersen "alternatif modelleri göster" yaz.`;
  }
  if (status === "empty") {
    return ` Farklı ${n} model ya da varyant var; görmek istersen "alternatif modelleri göster" yaz.`;
  }
  return "";
}

export function liveChatCopy(status: LiveChatStatus, shown = 0, found = 0): string {
  switch (status) {
    case "ok":
      return shown === 1
        ? "İnternette 1 ürün buldum. Fiyatlar mağaza listesinden alındı, güncel fiyatı mağaza sayfasında doğrula."
        : `İnternette ${shown} ürün buldum. Fiyatlar mağaza listesinden alındı, güncel fiyatı mağaza sayfasında doğrula.`;
    case "empty":
      return found > 0
        ? `İnternette ${found} ürün buldum ama hiçbiri aradığın ürün türüne ve bütçene uymadı. Aramayı değiştirmeyi dene.`
        : "İnternette bu arama için ürün bulamadım.";
    case "no_context":
      return "Önce ne aradığını söyler misin? Aradığın ürünü yazarsan internette de arayabilirim.";
    case "already_requested":
      return "Bu aramayı zaten internette yaptım; aşağıdaki sonuçlar geçerli. Farklı bir arama için ürünü ya da bütçeyi değiştir.";
    case "conversation_cap":
      return "Bu sohbette internet araması sınırına ulaştık. Yeni bir sohbette tekrar deneyebilirsin.";
    case "disabled":
      return "İnternet araması şu an kullanılamıyor. Katalogdaki sonuçlara devam edebilirim.";
    case "plan_blocked":
      return "İnternet araması şu an kota nedeniyle kullanılamıyor. Katalogdaki sonuçlara devam edebilirim.";
    case "limited":
      return "İnternet aramasının kullanım sınırına ulaşıldı. Bir süre sonra tekrar dene; katalogdaki sonuçlara devam edebilirim.";
    case "busy":
      return "Aynı arama zaten sürüyor. Birkaç saniye sonra tekrar dene.";
    case "unavailable":
      return "İnternet araması geçici olarak kullanılamıyor. Katalogdaki sonuçlara devam edebilirim.";
    case "error":
      return "İnternet araması başarısız oldu. Katalogdaki sonuçlara devam edebilirim, istersen tekrar deneyebilirsin.";
  }
}

const STATUS_FROM_LIVE: Readonly<Record<Exclude<LiveStatus, "ok">, LiveChatStatus>> = {
  disabled: "disabled",
  ineligible: "empty",
  busy: "busy",
  limited: "limited",
  unavailable: "unavailable",
  plan_blocked: "plan_blocked",
  error: "error",
};

// ---------------------------------------------------------------------------
// Plan (arama turu)
// ---------------------------------------------------------------------------

export interface LiveTurnMessage {
  role: "user" | "assistant";
  content: string;
  /** Daha önceki canlı arama yükü (yalnız asistan `notice`ları). */
  live?: ChatLivePayload | null;
}

export interface LiveTurnInput {
  userId: number;
  conversationId: string;
  messages: readonly LiveTurnMessage[];
  /** Sohbetin güncel arama niyeti; yoksa bağlam yok. */
  intent: SearchIntent | null;
  /**
   * Karar 0344: model bu turda bu aramanın istendiğini bildirdi. Kalıp aranmaz; kalıp mesajda yoksa ürün,
   * modelin anladığı niyetten (`intent`) alınır.
   */
  requested?: boolean;
  /** Bu turdan ÖNCEKİ arama niyeti; "bunun" gibi göndermelerde modelin yeni niyetinden önceliklidir. */
  previousIntent?: SearchIntent | null;
  /** Son gösterilen katalog ürünleri; "bunun" gibi göndermeleri çözmek için, yalnız gerektiğinde okunur. */
  shown?: () => Promise<readonly ShownProduct[]>;
}

export interface LiveTurnPlan {
  /** Asistan `notice` mesajının metni. */
  content: string;
  live: ChatLivePayload;
}

export interface LiveTurnDeps extends LiveDeps {
  store?: LiveSessionStore;
}

const liveEnv = (deps: LiveTurnDeps): Env => deps.env ?? process.env;

function offerBest(product: LiveProduct, eligible: ReadonlySet<LiveOfferId>): LiveListedOffer[] {
  const offers = product.offers.filter((o) => eligible.size === 0 || eligible.has(o.id));
  return offers.length > 0 ? offers : product.offers;
}

function cardOf(
  ref: string,
  product: LiveProduct,
  fit: LiveFitVerdict,
  eligible: ReadonlySet<LiveOfferId>,
): LiveChatCard {
  const offers = offerBest(product, eligible);
  // Fiyata göre artan (fiyatsız en sonda; eşitlikte sağlayıcı sırası). Çözümleme de en düşük fiyatlı teklifi seçer
  // (`resolveLiveChatLink`: `sorted[0]`), bu yüzden kart ile yönlendirme AYNI teklifi gösterir.
  const byPrice = offers
    .map((offer, index) => ({ offer, index }))
    .sort(
      (a, b) =>
        (a.offer.price.kurus ?? Number.POSITIVE_INFINITY) -
          (b.offer.price.kurus ?? Number.POSITIVE_INFINITY) || a.index - b.index,
    )
    .map((entry) => entry.offer);
  const cheapest = byPrice.find((o) => o.price.kurus !== null) ?? null;
  const sellers = [...new Set(byPrice.map((o) => o.seller).filter((s): s is string => s !== null))];
  return {
    ref,
    source: "live_web",
    title: product.title,
    sellers: sellers.slice(0, 4),
    offerCount: offers.length,
    priceKurus: cheapest?.price.kurus ?? null,
    priceSeller: cheapest?.seller ?? null,
    condition: liveCondition({
      title: cheapest?.title ?? product.title,
      secondHandCondition: cheapest?.secondHandCondition ?? null,
      seller: cheapest?.seller ?? null,
    }),
    priceTrust: "listed",
    fit,
    note:
      fit === "uncertain"
        ? "Ürün türü doğrulanamadı"
        : fit === "demoted"
          ? "Aradığın ürünün aksesuarı ya da parçası olabilir"
          : fit === "alternative"
            ? "Aradığın modelden farklı model ya da varyant"
            : null,
  };
}

// Oturum deposuna yazılan kayıt: yalnız sunucuda; çözümleme tutamacı tarayıcıya GİTMEZ.
interface StoredOffer {
  id: string;
  title: string;
  seller: string | null;
  priceKurus: number | null;
  handle: Record<string, string> | null;
}
export interface StoredProduct {
  productId: string;
  /** Sağlayıcı kimliği (`LiveProviderId`); çıkış kaydına yazılır. */
  provider: string;
  /** Mutlak bitiş (epoch ms): çözümleme yazımı bu süreyi UZATMAZ (üst sınır 30 dk). */
  exp: number;
  card: LiveChatCard;
  /** Sağlayıcı küçük görseli (yalnız gstatic beyaz listesi); yalnız görsel bayrağı açıkken yazılır, kullanıcıya VERİLMEZ. */
  imageUrl?: string;
  offers: StoredOffer[];
  /** Çözümlenmiş mağaza teklifleri (ikinci tıklamada kredi harcamamak için). */
  resolved?: StoredResolved;
  /** İkinci el ilan (karar 0342): adres baştan bilinir, sağlayıcıya yeniden gidilmez. */
  listing?: { url: string; platform: string; priceKurus: number | null };
}
interface StoredResolved {
  offers: {
    id: string;
    productId: string;
    seller: string;
    title: string | null;
    priceKurus: number | null;
    url: string | null;
    details: string[];
    originalPriceKurus: number | null;
  }[];
  hasMoreStores: boolean;
}

function toStoredOffer(o: LiveListedOffer): StoredOffer {
  return {
    id: o.id,
    title: o.title,
    seller: o.seller,
    priceKurus: o.price.kurus,
    handle: o.handle ? { ...o.handle.reveal() } : null,
  };
}

function listedFromStored(o: StoredOffer): LiveListedOffer {
  return {
    id: o.id as LiveOfferId,
    title: o.title,
    seller: o.seller,
    price: {
      kurus: o.priceKurus,
      status: o.priceKurus === null ? "missing" : "listed",
      text: null,
    },
    referencePriceKurus: null,
    position: null,
    promoTag: null,
    secondHandCondition: null,
    extensions: [],
    nearbyStore: false,
    image: null,
    googlePage: null,
    handle: o.handle ? new LiveResolveHandle(o.handle) : null,
  };
}

function priceBounds(intent: SearchIntent): { min: number | null; max: number | null } {
  return { min: intent.priceMin ?? null, max: intent.priceMax ?? null };
}

const clip = (text: string, max: number): string => text.replace(/\s+/g, " ").trim().slice(0, max);

/** Niyetten (modelin anladığı ürün) aranacak isteğin anahtarı: `planLiveTurn` ile AYNI metin ve bütçe (karar 0357). */
export function liveSearchRequestKey(intent: SearchIntent): string {
  const base = priceBounds(intent);
  return liveRequestKey(clip(intentSearchText(intent), 200), base.min, base.max);
}

/**
 * Mesaj açık bir internet ürün araması isteğiyse planı üretir ve aramayı koşturur; değilse (ya da sohbet bayrağı
 * kapalıysa) `null`: normal sohbet akışı (Gemini yorumlayıcı) hiç değişmez.
 */
export async function planLiveTurn(
  db: Database,
  input: LiveTurnInput,
  deps: LiveTurnDeps = {},
): Promise<LiveTurnPlan | null> {
  const env = liveEnv(deps);
  if (!isChatLiveEnabled(env)) return null;
  const last = input.messages.at(-1);
  if (last?.role !== "user") return null;
  const phrased = asksLiveProductSearch(last.content);
  if (!phrased && !input.requested) return null;

  const now = deps.now ?? (() => new Date());
  const make = (
    status: LiveChatStatus,
    requestKey: string,
    query: string,
    extra: Partial<Pick<ChatLivePayload, "refs" | "shown" | "found" | "expiresAt" | "alt">> = {},
  ): LiveTurnPlan => {
    const live: ChatLivePayload = {
      v: 1,
      requestKey,
      status,
      query: clip(query, 120),
      refs: [],
      shown: 0,
      found: 0,
      expiresAt: null,
      ...extra,
    };
    return {
      content:
        status === "empty" && (live.alt?.length ?? 0) > 0
          ? `İnternette aradığın modelde ürün bulamadım.${alternativesNote(status, live.alt)}`
          : liveChatCopy(status, live.shown, live.found) + alternativesNote(status, live.alt),
      live,
    };
  };

  // Karar 0322 (Faz C-2b): mesajda YENİ ürün varsa o ürün aranır ve önceki ürün/bütçe bağlamı KULLANILMAZ;
  // ürün yoksa ("internette de ara") sohbetin güncel niyeti kullanılır.
  const parsed: LiveRequestText = phrased
    ? parseLiveRequestText(last.content)
    : { product: "", refinement: "", priceMinTl: null, priceMaxTl: null };
  let text: string;
  let min: number | null;
  let max: number | null;
  if (parsed.product !== "") {
    text = clip(parsed.product, 120);
    min = parsed.priceMinTl;
    max = parsed.priceMaxTl;
  } else {
    if (!input.intent || input.intent.query.trim() === "") {
      return make("no_context", "0".repeat(16), "");
    }
    const base = priceBounds(input.intent);
    text = clip(`${intentSearchText(input.intent)} ${parsed.refinement}`.trim(), 200);
    min = parsed.priceMinTl ?? base.min;
    max = parsed.priceMaxTl ?? base.max;
  }
  const requestKey = liveRequestKey(text, min, max);

  // Takip bloklarında (süzgeç görünümü, karşılaştırma, değerlendirme) sağlayıcıya GİDİLMEDİ: arama sayılmaz.
  const prior = input.messages.flatMap((m) =>
    m.live && m.live.kind !== "secondhand" && m.live.view !== "filtered" && !m.live.follow
      ? [m.live]
      : [],
  );
  // Yalnız alternatif model bulunan arama da yapılmış sayılır (aynı istek ikinci krediyi harcamaz).
  const seen = prior.some(
    (p) =>
      p.requestKey === requestKey &&
      (p.status === "ok" || (p.status === "empty" && (p.alt?.length ?? 0) > 0)),
  );
  const decision = decideLiveSearch({
    adequacy: null,
    trigger: "user_request",
    liveAvailable: isLiveShoppingEnabled(env),
    requestKeySeen: seen,
    conversationLiveCalls: prior.filter((p) => p.status === "ok" || p.status === "empty").length,
    conversationLiveCap: LIVE_CHAT_CONVERSATION_CAP,
  });
  if (!decision.use) {
    const status: LiveChatStatus =
      decision.reason === "already_requested"
        ? "already_requested"
        : decision.reason === "conversation_cap"
          ? "conversation_cap"
          : "disabled";
    const reuse =
      status === "already_requested" ? prior.find((p) => p.requestKey === requestKey) : null;
    return make(
      status,
      requestKey,
      text,
      reuse
        ? {
            refs: reuse.refs,
            shown: reuse.shown,
            found: reuse.found,
            expiresAt: reuse.expiresAt,
            ...(reuse.alt ? { alt: reuse.alt } : {}),
          }
        : {},
    );
  }

  const outcome = await searchLive(
    db,
    { kind: "text", text },
    { userId: input.userId, ip: null },
    deps,
  );
  if (outcome.status !== "ok" || outcome.page === null) {
    const status = outcome.status === "ok" ? "error" : STATUS_FROM_LIVE[outcome.status];
    return make(status, requestKey, text);
  }

  // Karar 0370: istenen renkten baska renk yazan teklif gosterilmez.
  const products =
    relevanceMode(env) === "on"
      ? outcome.page.products
          .map((product) => ({
            ...product,
            offers: product.offers.filter((offer) => !contradictsColor(text, offer.title)),
          }))
          .filter((product) => product.offers.length > 0)
      : outcome.page.products;
  const fitted = fitLiveProducts(products, { queryText: text, priceMinTl: min, priceMaxTl: max });
  const shown = fitted.shown.slice(0, LIVE_CHAT_MAX_CARDS);
  const alternatives = fitted.alternatives.slice(0, LIVE_CHAT_MAX_CARDS);
  if (shown.length === 0 && alternatives.length === 0) {
    return make("empty", requestKey, text, { found: products.length });
  }

  const store = deps.store;
  if (!store) return make("unavailable", requestKey, text, { found: products.length });
  const ttl = liveChatTtlSeconds(env);
  const refs: string[] = [];
  const altRefs: string[] = [];
  try {
    for (const [group, out] of [
      [shown, refs],
      [alternatives, altRefs],
    ] as const) {
      for (const { product, fit } of group) {
        const ref = liveChatRef(input.conversationId, product.id);
        const eligible = new Set(fit.eligibleOfferIds);
        const card = cardOf(ref, product, fit.verdict, eligible);
        const imageUrl = isChatLiveImagesEnabled(env) ? safeThumbnail(product.image) : null;
        if (imageUrl) {
          card.imageSrc = `/api/sohbet/${input.conversationId}/canli-gorsel/${ref}`;
        }
        const stored: StoredProduct = {
          productId: product.id,
          provider: product.provider,
          exp: now().getTime() + ttl * 1000,
          card,
          ...(imageUrl ? { imageUrl } : {}),
          offers: offerBest(product, eligible).map(toStoredOffer),
        };
        await store.put(storeKey(input.conversationId, ref, "p"), JSON.stringify(stored), ttl);
        out.push(ref);
      }
    }
  } catch (error) {
    console.warn(
      "[chat-live] session store failed",
      error instanceof Error ? error.name : "unknown",
    );
    return make("unavailable", requestKey, text, { found: products.length });
  }
  const expiresAt = new Date(now().getTime() + ttl * 1000).toISOString();
  return make(refs.length > 0 ? "ok" : "empty", requestKey, text, {
    refs,
    shown: refs.length,
    found: products.length,
    expiresAt,
    ...(altRefs.length > 0 ? { alt: altRefs } : {}),
  });
}

// ---------------------------------------------------------------------------
// Kartları okuma (oturum içinde yeniden kullanım)
// ---------------------------------------------------------------------------

export type LiveCardsResult =
  | { state: "ok"; cards: LiveChatCard[] }
  /** Süre doldu ya da depo erişilemez: kullanıcıya dürüstçe "süresi doldu" gösterilir, yeniden arama kullanıcı kararı. */
  | { state: "expired" };

export async function loadLiveChatCards(
  store: LiveSessionStore,
  conversationId: string,
  refs: readonly string[],
): Promise<LiveCardsResult> {
  const cards: LiveChatCard[] = [];
  for (const ref of refs) {
    if (!isLiveChatRef(ref)) continue;
    const raw = await store.get(storeKey(conversationId, ref, "p")).catch(() => null);
    const parsed = raw ? parseStored(raw) : null;
    if (parsed) cards.push(parsed.card);
  }
  return cards.length === 0 && refs.length > 0 ? { state: "expired" } : { state: "ok", cards };
}

function parseStored(raw: string): StoredProduct | null {
  try {
    const value = JSON.parse(raw) as StoredProduct;
    if (!value || typeof value.productId !== "string" || !Array.isArray(value.offers)) return null;
    if (typeof value.exp !== "number" || typeof value.provider !== "string") return null;
    return value;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Tıklama anında mağaza bağlantısı
// ---------------------------------------------------------------------------

export type LiveLinkStatus =
  | "ok"
  | "link_disabled"
  | "expired"
  | "not_found"
  | "no_link"
  | "disabled"
  | "plan_blocked"
  | "limited"
  | "busy"
  | "unavailable"
  | "error";

export interface LiveLinkAlternative {
  seller: string;
  priceKurus: number | null;
  /** Tek kullanımlık, kayıtlı çıkış yolu (`/git/x/...`); mağaza adresi tarayıcıya VERİLMEZ. */
  goPath: string;
}

export interface LiveLinkResult {
  status: LiveLinkStatus;
  /**
   * Yalnız `ok` iken ve `CHAT_LIVE_OUTBOUND=on` iken: tek kullanımlık, kayıtlı çıkış yolu (`/git/x/<sohbet>/<jeton>`).
   * Mağaza adresi doğrudan verilmez; yönlendirme yolu `external_click` yazar (karar 0323).
   */
  goPath: string | null;
  seller: string | null;
  /** Çözümlenen güncel fiyat (kuruş) ve listedekinden farkı. */
  currentPriceKurus: number | null;
  priceChanged: boolean;
  priceDeltaKurus: number | null;
  campaignDiscountKurus: number | null;
  outOfStock: boolean;
  warnings: LiveMatchWarning[];
  /** Aynı varyantın diğer satıcıları (etiketli; listedeki mağazanın yerine GEÇMEZ), en çok 4. */
  alternatives: LiveLinkAlternative[];
  /** Yalnız rengi farklı / varyantı elenen teklif sayıları (kullanıcıya ayrı gösterilir). */
  otherColorCount: number;
  excludedCount: number;
  /** Çözümlenen teklifin durumu (mağaza sayfası başlığı/ayrıntısı + karttaki durum); yeni ya da bilinmiyorsa `null`. */
  condition: LiveCondition | null;
  message: string;
}

const EMPTY_LINK: Omit<LiveLinkResult, "status" | "message"> = {
  condition: null,
  goPath: null,
  seller: null,
  currentPriceKurus: null,
  priceChanged: false,
  priceDeltaKurus: null,
  campaignDiscountKurus: null,
  outOfStock: false,
  warnings: [],
  alternatives: [],
  otherColorCount: 0,
  excludedCount: 0,
};

const LINK_COPY: Readonly<Record<Exclude<LiveLinkStatus, "ok">, string>> = {
  link_disabled:
    "Mağaza bağlantısı bu aşamada kapalı; ürünü yalnız listelenen bilgilerle görebilirsin.",
  expired: "Bu sonucun süresi doldu. İstersen internette yeniden arayabilirim.",
  not_found: "Bu ürün bu sohbette bulunamadı.",
  no_link: "Bu mağaza için doğrudan ürün bağlantısı bulunamadı. Başka bir satıcıyı deneyebilirsin.",
  disabled: "İnternet araması şu an kullanılamıyor.",
  plan_blocked: "Bağlantı çözümleme şu an kota nedeniyle kullanılamıyor.",
  limited: "Bağlantı çözümlemenin kullanım sınırına ulaşıldı. Bir süre sonra tekrar dene.",
  busy: "Bu ürün için bağlantı zaten çözümleniyor. Birkaç saniye sonra tekrar dene.",
  unavailable: "Bağlantı çözümleme geçici olarak kullanılamıyor.",
  error: "Mağaza bağlantısı çözümlenemedi. Tekrar deneyebilirsin.",
};

const LINK_FROM_LIVE: Readonly<
  Record<
    Exclude<LiveStatus, "ok">,
    Exclude<LiveLinkStatus, "ok" | "link_disabled" | "expired" | "not_found">
  >
> = {
  disabled: "disabled",
  ineligible: "error",
  busy: "busy",
  limited: "limited",
  unavailable: "unavailable",
  plan_blocked: "plan_blocked",
  error: "error",
};

const fail = (status: Exclude<LiveLinkStatus, "ok">): LiveLinkResult => ({
  ...EMPTY_LINK,
  status,
  message: LINK_COPY[status],
});

export interface LiveLinkInput {
  userId: number;
  conversationId: string;
  ref: string;
  /** Kartın hangi mağaza teklifi (listedeki sıra); varsayılan en düşük fiyatlı. */
  offerIndex?: number;
}

/**
 * Tıklama anı çözümlemesi. Sahiplik (sohbet bu kullanıcının mı) ÇAĞIRANDA doğrulanır; burada referans yalnız bu
 * sohbetin anahtarıyla okunur, başka sohbetin referansı bulunamaz.
 */
export async function resolveLiveChatLink(
  db: Database,
  input: LiveLinkInput,
  deps: LiveTurnDeps = {},
): Promise<LiveLinkResult> {
  const env = liveEnv(deps);
  if (!isLiveChatRef(input.ref)) return fail("not_found");
  // Bağlantı verilmeyecekse sağlayıcıya GİDİLMEZ (kredi harcanmaz).
  if (!isChatLiveOutboundEnabled(env)) return fail("link_disabled");
  // Kullanıcı izin listesi (`CHAT_LIVE_USERS`): listede olmayan hesap sağlayıcıya GİDEMEZ (kredi harcanmaz).
  if (!isChatLiveUserAllowed(input.userId, env)) return fail("disabled");
  const store = deps.store;
  if (!store) return fail("unavailable");
  let raw: string | null;
  try {
    raw = await store.get(storeKey(input.conversationId, input.ref, "p"));
  } catch {
    return fail("unavailable");
  }
  if (raw === null) return fail("expired");
  const product = parseStored(raw);
  if (!product) return fail("expired");
  const clock = (deps.now ?? (() => new Date()))();
  const remainingSec = Math.floor((product.exp - clock.getTime()) / 1000);
  if (remainingSec <= 0) return fail("expired");

  if (product.listing) {
    let goPath: string | null = null;
    try {
      goPath = await mintExit(
        store,
        input.conversationId,
        {
          userId: input.userId,
          ref: input.ref,
          provider: product.provider,
          seller: product.listing.platform,
          priceKurus: product.listing.priceKurus,
          kind: "listed_store",
          url: product.listing.url,
        },
        Math.min(LIVE_EXIT_TTL_SECONDS, remainingSec),
      );
    } catch {
      return fail("unavailable");
    }
    if (goPath === null) return fail("no_link");
    return {
      ...EMPTY_LINK,
      status: "ok",
      goPath,
      seller: product.listing.platform,
      message: "İlanın yayında olup olmadığını ve fiyatını ilan sayfasında kontrol et.",
    };
  }

  const sorted = [...product.offers].sort(
    (a, b) =>
      (a.priceKurus ?? Number.POSITIVE_INFINITY) - (b.priceKurus ?? Number.POSITIVE_INFINITY),
  );
  const picked = input.offerIndex === undefined ? sorted[0] : product.offers[input.offerIndex];
  if (!picked) return fail("not_found");
  const listed = listedFromStored(picked);

  let offers = product.resolved;
  if (!offers) {
    if (listed.handle === null) return fail("no_link");
    const out = await resolveLive(
      db,
      { productId: product.productId as LiveProductId, handle: listed.handle },
      { userId: input.userId, ip: null },
      deps,
    );
    if (out.status !== "ok" || out.offers === null) {
      return fail(out.status === "ok" ? "error" : LINK_FROM_LIVE[out.status]);
    }
    offers = {
      hasMoreStores: out.offers.hasMoreStores,
      offers: out.offers.offers.map((o) => ({
        id: o.id,
        productId: o.productId,
        seller: o.seller,
        title: o.title,
        priceKurus: o.price.kurus,
        url: o.url,
        details: o.details,
        originalPriceKurus: o.originalPriceKurus ?? null,
      })),
    };
    try {
      // Kalan ömürle yazılır: çözümleme kaydın ömrünü UZATMAZ (mutlak 30 dk).
      await store.put(
        storeKey(input.conversationId, input.ref, "p"),
        JSON.stringify({ ...product, resolved: offers } satisfies StoredProduct),
        remainingSec,
      );
    } catch {
      // Yeniden kullanım kaybolur (ikinci tıklama kredi harcar); sonuç yine de döner.
    }
  }

  const set = {
    productId: product.productId as LiveProductId,
    title: null,
    brand: null,
    priceRangeText: null,
    hasMoreStores: offers.hasMoreStores,
    variants: [],
    meta: { wallMs: 0, providerSeconds: null },
    offers: offers.offers.map(
      (o): LiveOffer => ({
        id: o.id as LiveOfferId,
        productId: o.productId as LiveProductId,
        seller: o.seller,
        title: o.title,
        price: {
          kurus: o.priceKurus,
          status: o.priceKurus === null ? "missing" : "listed",
          text: null,
        },
        shippingText: null,
        totalKurus: null,
        originalPriceKurus: o.originalPriceKurus,
        rating: null,
        reviews: null,
        details: o.details,
        url: o.url,
        urlHost: o.url ? new URL(o.url).hostname : null,
        urlRejected: o.url ? null : "missing",
      }),
    ),
  };
  const match = matchLiveOffer(listed, set);
  const counts = {
    otherColorCount: match.otherColors.length,
    excludedCount: match.excluded.length,
  };
  const exitTtl = Math.min(LIVE_EXIT_TTL_SECONDS, remainingSec);
  const exitBase = { userId: input.userId, ref: input.ref, provider: product.provider };
  let goPath: string | null = null;
  const alternatives: LiveLinkAlternative[] = [];
  try {
    if (match.resolved !== null && match.resolved.url !== null) {
      goPath = await mintExit(
        store,
        input.conversationId,
        {
          ...exitBase,
          seller: match.resolved.seller,
          priceKurus: match.currentPriceKurus,
          kind: "listed_store",
          url: match.resolved.url,
        },
        exitTtl,
      );
    }
    for (const alt of match.alternatives.slice(0, 4)) {
      if (alt.url === null) continue;
      const altPath = await mintExit(
        store,
        input.conversationId,
        {
          ...exitBase,
          seller: alt.seller,
          priceKurus: alt.price.kurus,
          kind: "alternative_store",
          url: alt.url,
        },
        exitTtl,
      );
      if (altPath !== null) {
        alternatives.push({ seller: alt.seller, priceKurus: alt.price.kurus, goPath: altPath });
      }
    }
  } catch {
    return fail("unavailable");
  }
  if (match.resolved === null || goPath === null) {
    return { ...fail("no_link"), alternatives, ...counts };
  }
  return {
    status: "ok",
    goPath,
    condition:
      liveCondition({
        title: match.resolved.title,
        seller: match.resolved.seller,
        details: match.resolved.details,
      }) ??
      product.card.condition ??
      null,
    seller: match.resolved.seller,
    currentPriceKurus: match.currentPriceKurus,
    priceChanged: match.status === "price_changed",
    priceDeltaKurus: match.priceDeltaKurus,
    campaignDiscountKurus: match.campaignDiscountKurus,
    outOfStock: match.resolvedOutOfStock,
    warnings: match.warnings,
    alternatives,
    ...counts,
    message:
      match.status === "price_changed"
        ? "Mağazadaki güncel fiyat listedekinden farklı; aşağıda güncel fiyatı görüyorsun."
        : "Mağaza bağlantısı hazır. Fiyatı ve stoğu mağaza sayfasında doğrula.",
  };
}

// ---------------------------------------------------------------------------
// Kayıtlı çıkış (karar 0323): jeton -> external_click -> yönlendirme
// ---------------------------------------------------------------------------

interface StoredExit {
  userId: number;
  ref: string;
  provider: string;
  seller: string;
  priceKurus: number | null;
  kind: "listed_store" | "alternative_store";
  /** Kanonik, doğrulanmış mağaza ürün adresi (yalnız sunucu deposunda; tarayıcıya verilmez). */
  url: string;
}

const exitKey = (conversationId: string, token: string): string =>
  `chatlive:${conversationId}:x:${token}`;
const EXIT_TOKEN_RE = /^[A-Za-z0-9_-]{24}$/;

/**
 * Yalnız DOĞRULANMIŞ mağaza adresi için jeton üretir: https, standart port, kimlik bilgisi/özel ağ/IP yok, arama-liste
 * -kök sayfa değil. Doğrulanamazsa `null` (bağlantı hiç verilmez).
 */
async function mintExit(
  store: LiveSessionStore,
  conversationId: string,
  entry: StoredExit,
  ttlSeconds: number,
): Promise<string | null> {
  const safe = toSafePublicUrl(entry.url);
  if (!safe || !looksLikeProductPage(safe.url)) return null;
  const token = randomBytes(18).toString("base64url");
  const stored: StoredExit = { ...entry, url: safe.url };
  await store.put(exitKey(conversationId, token), JSON.stringify(stored), ttlSeconds);
  return `/git/x/${conversationId}/${token}`;
}

export type LiveExitStatus =
  | "ok"
  /** Bayrak kapalı. */
  | "disabled"
  /** Biçimsiz sohbet kimliği/jeton. */
  | "invalid"
  /** Jeton yok, kullanıldı ya da süresi doldu. */
  | "expired"
  /** Jeton başka kullanıcıya ait. */
  | "forbidden"
  /** Kayıt yazılamadı: yönlendirme YAPILMAZ (fail-closed). */
  | "record_failed";

export type LiveExitResult =
  | { status: "ok"; url: string; clickId: string }
  | { status: Exclude<LiveExitStatus, "ok"> };

export interface LiveExitInput {
  conversationId: string;
  token: string;
  userId: number;
  /** Anonim/oturum kimliği (`session_id`); kayıt zorunlu alanı. */
  sessionId: string;
}

/**
 * Tıklamayı tüketir: jeton tek kullanımlıktır, kullanıcıya bağlıdır, adres yeniden doğrulanır ve `external_click`
 * YAZILMADAN adres döndürülmez. Saklanan satır: opak referans, mağaza ana makine adı, listedeki fiyat, sağlayıcı kimliği.
 */
export async function consumeLiveExit(
  db: Database,
  input: LiveExitInput,
  deps: LiveTurnDeps = {},
): Promise<LiveExitResult> {
  if (!isChatLiveOutboundEnabled(liveEnv(deps))) return { status: "disabled" };
  if (!isChatLiveUserAllowed(input.userId, liveEnv(deps))) return { status: "disabled" };
  if (!UUID_RE.test(input.conversationId) || !EXIT_TOKEN_RE.test(input.token)) {
    return { status: "invalid" };
  }
  const store = deps.store;
  if (!store) return { status: "expired" };
  let raw: string | null;
  try {
    raw = await store.take(exitKey(input.conversationId, input.token));
  } catch {
    return { status: "expired" };
  }
  if (raw === null) return { status: "expired" };
  let entry: StoredExit;
  try {
    entry = JSON.parse(raw) as StoredExit;
  } catch {
    return { status: "expired" };
  }
  if (entry.userId !== input.userId) return { status: "forbidden" };
  const safe = toSafePublicUrl(entry.url);
  if (!safe || !looksLikeProductPage(safe.url) || !isLiveChatRef(entry.ref)) {
    return { status: "invalid" };
  }
  try {
    const { id } = await recordExternalClick(db, {
      userId: input.userId,
      sessionId: input.sessionId,
      provider: entry.provider,
      liveRef: entry.ref,
      linkKind: entry.kind,
      sellerHost: safe.host,
      priceKurus: entry.priceKurus,
    });
    return { status: "ok", url: safe.url, clickId: id };
  } catch (error) {
    console.warn(
      "[chat-live] external click failed",
      error instanceof Error ? error.name : "unknown",
    );
    return { status: "record_failed" };
  }
}

// ---------------------------------------------------------------------------
// AI danışmanlık / karşılaştırma için veri sözleşmesi (TÜKETİCİ HENÜZ YOK)
// ---------------------------------------------------------------------------

/**
 * Harici ürünün danışman/karşılaştırma katmanının ileride tüketeceği KANIT sözleşmesi. Katalog kanıtından
 * (`advisor/` normalize öznitelik, kimlik kayıtları) farklı olarak teknik özellik/kimlik/performans İÇERMEZ:
 * yalnız doğrulanabilir liste alanları. Danışman bunu henüz okumaz (`LIVE_CHAT_CAPABILITIES.advisor === false`);
 * sözleşme yalnız o gün yeniden tasarım gerektirmesin diye sabittir.
 */
/** Danışmana giden katalog ürünü (kimlik GERÇEK `product.id`; fiyat güncel kayıt). */
export interface CatalogEvidenceInput {
  source: "catalog";
  productId: number;
  title: string;
  brand: string | null;
  sellers: string[];
  priceKurus: number | null;
  priceApprox: boolean;
}

/** Danışman kanıtı kaynağı: harici ya da katalog. Kimlik uzayları ayrıdır. */
export type AdvisorInput = LiveProductEvidence | CatalogEvidenceInput;

export interface LiveProductEvidence {
  ref: string;
  source: "live_web";
  title: string;
  sellers: string[];
  priceKurus: number | null;
  priceTrust: "listed";
  fit: LiveFitVerdict;
}

export function liveEvidenceOf(card: LiveChatCard): LiveProductEvidence {
  return {
    ref: card.ref,
    source: card.source,
    title: card.title,
    sellers: card.sellers,
    priceKurus: card.priceKurus,
    priceTrust: card.priceTrust,
    fit: card.fit,
  };
}

// ---------------------------------------------------------------------------
// Ürün görseli aktarımı (karar 0326)
// ---------------------------------------------------------------------------

/** Yalnız Google küçük görsel kümesi; başka alan adı, yol ya da kimlik bilgisi asla kabul edilmez. */
const THUMB_HOST = /^encrypted-tbn\d\.gstatic\.com$/;
const IMAGE_MAX_BYTES = 400_000;
const IMAGE_IDLE_TIMEOUT_MS = 3_000;
const IMAGE_TOTAL_TIMEOUT_MS = 5_000;
const IMAGE_TYPE = /^image\/(?:jpeg|png|webp)\b/;

function safeThumbnail(image: { url: string; source: string } | null): string | null {
  if (!image || image.source !== "provider_thumbnail") return null;
  try {
    const url = new URL(image.url);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    return THUMB_HOST.test(url.hostname) ? url.toString() : null;
  } catch {
    return null;
  }
}

function hasImageSignature(b: Buffer): boolean {
  const jpeg = b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const png =
    b.length > 8 &&
    b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const webp =
    b.length > 12 &&
    b.subarray(0, 4).toString("latin1") === "RIFF" &&
    b.subarray(8, 12).toString("latin1") === "WEBP";
  return jpeg || png || webp;
}

export type LiveImageResult =
  | { status: "ok"; body: Buffer; contentType: string }
  | { status: "not_found" | "disabled" | "unavailable" };

export interface LiveImageDeps extends LiveTurnDeps {
  /** Test için enjekte edilir; varsayılan SSRF-güvenli `safeGet`. */
  fetchImage?: (url: string) => Promise<{
    status: number;
    contentType: string;
    body: Buffer;
    contentLength?: number | null;
  } | null>;
}

/**
 * Kartın görselini SUNUCUDA indirip aktarır: kullanıcının IP'si/çerezi/Referer'ı Google'a gitmez (CLAUDE.md "üçüncü taraf
 * CDN yok"). Hiçbir şey saklanmaz (önbellek yok); adres yalnız ≤ 30 dk oturum kaydından okunur, istemciden gelmez.
 * Sahiplik (sohbet bu kullanıcının mı) ÇAĞIRANDA doğrulanır. Kredi harcamaz (SerpApi'ye gidilmez).
 */
export async function fetchLiveChatImage(
  input: { userId: number; conversationId: string; ref: string },
  deps: LiveImageDeps = {},
): Promise<LiveImageResult> {
  const env = liveEnv(deps);
  // İlan görselleri (karar 0342) kendi pilot kapısındadır; alışveriş görselleri CHAT_LIVE_IMAGES ister.
  const images = isChatLiveImagesEnabled(env);
  const listings = isSecondHandEnabledFor(input.userId, env);
  if ((!images && !listings) || !isChatLiveEnabledFor(input.userId, env)) {
    return { status: "disabled" };
  }
  if (!isLiveChatRef(input.ref) || !deps.store) return { status: "not_found" };
  let raw: string | null;
  try {
    raw = await deps.store.get(storeKey(input.conversationId, input.ref, "p"));
  } catch {
    return { status: "unavailable" };
  }
  const stored = raw ? parseStored(raw) : null;
  if (!stored || !stored.imageUrl) return { status: "not_found" };
  if (stored.listing ? !listings : !images) return { status: "disabled" };
  const url = stored.listing
    ? listingThumbnail(stored.imageUrl)
    : safeThumbnail({ url: stored.imageUrl, source: "provider_thumbnail" });
  if (!url) return { status: "not_found" };
  const hosts = stored.listing ? LISTING_THUMB_HOSTS : THUMB_HOST;
  const fetchImage =
    deps.fetchImage ??
    (async (target: string) => {
      const res = await safeGet(target, {
        maxBytes: IMAGE_MAX_BYTES,
        accept: "image/jpeg,image/png,image/webp",
        timeoutMs: IMAGE_IDLE_TIMEOUT_MS,
        // Toplam süre sınırı (boşta kalma süresi yavaş sızdıran yanıtı kesmez) ve yalnız gstatic'e yönlendirme.
        signal: AbortSignal.timeout(IMAGE_TOTAL_TIMEOUT_MS),
        // Yalnız gstatic küçük görsel kümesi (ilk adres ve her yönlendirme); genel alışveriş engel listesi bu dar desen için atlanır.
        onlyHost: hosts,
      });
      return res
        ? {
            status: res.status,
            contentType: res.contentType,
            body: res.body,
            contentLength: res.contentLength,
          }
        : null;
    });
  try {
    const res = await fetchImage(url);
    if (!res || res.status !== 200 || !IMAGE_TYPE.test(res.contentType)) {
      return { status: "unavailable" };
    }
    if (res.body.length === 0 || res.body.length >= IMAGE_MAX_BYTES) {
      return { status: "unavailable" };
    }
    // Bağlantı yarıda kesildiyse (bildirilen uzunluk ≠ gelen) eksik görsel iletilmez.
    if (res.contentLength != null && res.contentLength !== res.body.length) {
      return { status: "unavailable" };
    }
    // İçerik türüne güvenilmez: gövde gerçekten JPEG/PNG/WebP imzası taşımalı (SVG/HTML/betik aktarılmaz).
    if (!hasImageSignature(res.body)) return { status: "unavailable" };
    return {
      status: "ok",
      body: res.body,
      contentType: res.contentType.split(";")[0] ?? "image/jpeg",
    };
  } catch {
    return { status: "unavailable" };
  }
}
