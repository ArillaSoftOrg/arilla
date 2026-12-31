/**
 * `/yonetim` yetki haritası (docs/decisions/0039). Rol sistemi değişmez:
 * `app_user.role` tek kaynaktır, burada yalnızca rolden yeteneğe sabit bir
 * eşleme vardır. Tablo yok, arayüzden rol atama yok — rol yükseltme hâlâ
 * yalnızca elle SQL ile yapılır.
 *
 * İki savunma hattı:
 * 1. `apps/web/app/lib/dal.ts` `requireCapability` — her sayfa ve server action.
 * 2. Buradaki `assertCapability` — her core mutasyonu kendi içinde tekrar
 *    denetler. Yarın `apps/api` ya da `apps/mcp` aynı fonksiyonu çağırırsa
 *    web katmanındaki kontrolü atlayamaz.
 */
import type { UserRole } from "../auth/types.ts";

export type Capability =
  | "maintenance.read"
  | "maintenance.manage"
  | "admin.access"
  | "matching.review"
  | "dictionary.write"
  | "catalog.read"
  | "diagnostics.read"
  | "merchant.read"
  | "ingest.read"
  | "merchant.manage"
  | "catalog.write"
  | "audit.read"
  | "users.read"
  /** `/yonetim/islemler`: partition, yetim, maliyet, KVKK temizlik durumu. */
  | "operations.read"
  /**
   * Lansman öncesi kapalı ürünü görme (`PRODUCT_ACCESS` kapalıyken).
   * YALNIZCA yönetici (karar 0043): moderatör yönetim konsolunu kullanır
   * ama public ürün kilidini aşamaz.
   */
  | "product.preview"
  /**
   * `/yonetim/kampanyalar`: pazarlama e-postası taslağı, test gönderimi,
   * gerçek gönderim (taze giriş ile, karar 0044) ve iptal. Yalnızca yönetici
   * (karar 0048).
   */
  | "marketing.manage"
  /**
   * `/yonetim/formlar`: form / anket olusturma, yayinlama, kapatma ve
   * sonuclari gorme (karar 0058). Yanitlar hesaba bagli olabilir; yalnizca
   * yonetici.
   */
  | "forms.manage"
  /**
   * `/yonetim/mesajlar`: iletişim formu ve geri bildirim gelen kutusu (karar
   * 0061). Ad, e-posta ve serbest metin içerir; yalnızca yönetici. Her liste
   * görüntülemesi `messages.list_view` olarak denetime yazılır.
   */
  | "messages.read"
  /**
   * `/yonetim/ai-geri-bildirim`: sohbet oylari, nedenler ve serbest metin yorumlar
   * (karar 0079). Yorum kisisel veri icerebilir; yalnizca yonetici. Sohbet METNI
   * bu yetkiyle gorunmez. Her liste/detay goruntuleme denetime yazilir.
   */
  | "feedback.chat.read"
  /**
   * Kullanıcı ayrıntısının hassas sekmeleri: Aktivite, Oturumlar, Aramalar,
   * Affiliate (karar 0049 §3). Yalnızca yönetici; her görüntüleme
   * `users.view_tab` olarak denetime yazılır.
   */
  | "users.activity.read"
  /**
   * Tam e-posta/telefonu tek hesap için gösterme (karar 0049 §2). Yalnızca
   * yönetici ve taze giriş ister (`requireFreshCapability`); her gösterim
   * `users.reveal_contact` olarak yazılır, değerin kendisi yazılmaz.
   */
  | "users.contact.reveal"
  /**
   * Bir hesabın bütün oturumlarını kapatma (ele geçirilmiş hesap şüphesi).
   * Yalnızca yönetici, taze giriş ile (karar 0050).
   */
  | "users.sessions.revoke"
  /**
   * `/yonetim/ai` (karar 0085): model kullanımı, token, tahmini maliyet, kota ve
   * sağlayıcı tavanı — yalnızca toplamlar; kullanıcı başına AI maliyeti ve
   * sohbet içeriği bu yetenekle de görünmez. Yalnızca yönetici.
   */
  | "ai.read"
  /**
   * `/yonetim/yolculuk` (karar 0085): kayıt, rıza oranı, arama ve rızalı
   * huni örneklemi; kimliksiz toplamlar, küçük hücreler gizlenir. Yalnızca
   * yönetici.
   */
  | "analytics.read"
  /**
   * `/yonetim/affiliate` (karar 0085): mağaza çıkışı (attribution) toplamları
   * ve affiliate kapsamı. Ticari bilgi; yalnızca yönetici.
   */
  | "affiliate.read"
  /**
   * `/yonetim/trendler` (karar 0086): trendi yayınlama/geri çekme/arşivleme,
   * öne çıkarma ve sıralama. Kamuya açık yüzeyi değiştirir: yalnızca yönetici,
   * gerekçe zorunlu, taze giriş, her değişiklik aynı işlemde denetime.
   * Ürün bağları (`trend_product`) curate işinindir; bu yetenekle değişmez.
   */
  | "trends.manage"
  /**
   * `/yonetim/mesajlar` durum ve öncelik (karar 0086): mevcut `feedback.status`
   * / `priority` kolonları; geçişler sınırlı, her değişiklik denetime.
   */
  | "messages.triage"
  /** `/yonetim/lig` (karar 0382): rapor, bildirim ve geri bildirim onayi, davet durdurma. */
  | "league.manage"
  /** `/yonetim/ayarlar` (karar 0086): etkin bayrak ve limitler, SALT OKUNUR; sır gösterilmez. */
  | "config.read"
  /**
   * `/yonetim/trafik` ve genel bakış trafik özeti (karar 0087): GA4 Data API
   * toplamları (rızalı örneklem). Salt okunur; kişi düzeyinde veri yok.
   */
  | "traffic.read"
  /**
   * `/yonetim/veri-zekasi` (karar 0103): veri toplama denetimi, olay hacmi, veri
   * seti geçmişi ve kalite raporları. Yalnızca toplamlar; kişi düzeyi yok.
   */
  | "data.read"
  /**
   * Veri seti ÜRETİMİ (karar 0103): rızalı olaylardan toplulaştırma. Yalnızca
   * yönetici, gerekçe zorunlu, denetime yazılır. Hukuki bayrak kapalıyken üretim
   * yapılmaz (`DATA_INTELLIGENCE_BUILD_ENABLED`).
   */
  | "data.build"
  /**
   * Veri seti DIŞA AKTARIMI (karar 0103): CSV/JSON/sözlük/kalite/SHA-256.
   * Yalnızca yönetici, taze giriş, her indirme denetime yazılır. Hukuki bayrak ve
   * kaynak onayı olmadan çalışmaz.
   */
  | "data.export"
  /**
   * `/yonetim/raporlar` (karar 0386): kullanım raporlarını görme ve CSV indirme.
   * Yalnızca toplam sayılar; yalnızca yönetici, her indirme denetime yazılır.
   */
  | "reports.read"
  /** Yeni rapor üretme (karar 0386): numaralı, değiştirilemez kayıt. */
  | "reports.generate"
  /**
   * `/yonetim/takip-baglantilari` (karar 0115): bağlantı listesi ve tıklama
   * istatistikleri (yalnızca sayaç; kişi tanımlayıcısı yok). Yalnızca yönetici.
   */
  | "links.read"
  /**
   * Takip bağlantısı oluşturma, düzenleme, pasife alma (karar 0115). Kamuya
   * açık adresleri değiştirir: yalnızca yönetici, taze giriş, denetim kaydı.
   */
  | "links.manage"
  /**
   * `/yonetim/eposta` (karar 0222): e-posta anahtarlarını görme ve değiştirme, şablon önizlemesi.
   * Giden e-postayı açıp kapatır; yalnızca yönetici, her değişiklik aynı işlemde denetime.
   */
  | "email.manage";

/** Mutasyonu yapan kişi. Rol, istek anında veritabanından okunmuş olmalıdır. */
export interface AdminActor {
  userId: number;
  role: UserRole;
}

const MODERATOR_CAPABILITIES: readonly Capability[] = [
  "admin.access",
  "matching.review",
  "dictionary.write",
  "catalog.read",
  "diagnostics.read",
  "merchant.read",
  "ingest.read",
];

const ADMIN_CAPABILITIES: readonly Capability[] = [
  "maintenance.read",
  "maintenance.manage",
  ...MODERATOR_CAPABILITIES,
  "merchant.manage",
  "catalog.write",
  "audit.read",
  "users.read",
  "operations.read",
  // Karar 0043: lansman öncesi önizleme yalnızca yöneticinin.
  "product.preview",
  // Karar 0048: kullanıcılara toplu e-posta yalnızca yöneticiden.
  "marketing.manage",
  // Karar 0058: form / anket merkezi yalnizca yoneticinin.
  "forms.manage",
  // Karar 0061: iletisim/geri bildirim gelen kutusu kisisel veri icerir.
  "messages.read",
  // Karar 0079: sohbet geri bildirimi yorumlari kisisel veri icerebilir.
  "feedback.chat.read",
  // Karar 0049: kullanıcı aktivitesi ve tam iletişim bilgisi yalnızca yöneticinin.
  "users.activity.read",
  "users.contact.reveal",
  // Karar 0050: oturum kapatma yalnızca yöneticiden.
  "users.sessions.revoke",
  // Karar 0085: analitik merkez ekranlari (toplamlar) yalnizca yoneticinin.
  "ai.read",
  "analytics.read",
  "affiliate.read",
  // Karar 0086: trend yönetimi, gelen kutusu triyajı, yapılandırma görünümü.
  "trends.manage",
  "messages.triage",
  "league.manage",
  "config.read",
  // Karar 0087: GA4 trafik raporları.
  "traffic.read",
  // Karar 0103: veri zekâsı — okuma, üretim, dışa aktarım yalnızca yöneticinin.
  "data.read",
  "data.build",
  "data.export",
  // Karar 0386: kullanım raporları yalnızca yöneticinin.
  "reports.read",
  "reports.generate",
  // Karar 0115: takip bağlantıları (kamuya açık kısa adresler) yalnızca yöneticinin.
  "links.read",
  "links.manage",
  // Karar 0222: e-posta anahtarları yalnızca yöneticinin.
  "email.manage",
];

const ROLE_CAPABILITIES: Readonly<Record<UserRole, ReadonlySet<Capability>>> = {
  user: new Set(),
  creator: new Set(),
  moderator: new Set(MODERATOR_CAPABILITIES),
  admin: new Set(ADMIN_CAPABILITIES),
};

const NO_CAPABILITIES: ReadonlySet<Capability> = new Set();

/**
 * Rolün yetenekleri (salt okunur kopya). Arayüzde bağlantı gösterim koşulu
 * içindir (`FindingList`); yetki kararı her zaman `hasCapability`/
 * `assertCapability` ile sunucuda verilir.
 */
export function capabilitiesFor(role: UserRole): ReadonlySet<Capability> {
  return new Set(ROLE_CAPABILITIES[role] ?? NO_CAPABILITIES);
}

/** Bilinmeyen rol (ör. ileride eklenen ama buraya işlenmeyen) hiçbir yetki almaz. */
export function hasCapability(role: UserRole, capability: Capability): boolean {
  return ROLE_CAPABILITIES[role]?.has(capability) ?? false;
}

export class AdminForbiddenError extends Error {
  readonly capability: Capability;

  constructor(capability: Capability) {
    super(`yetki yok: ${capability}`);
    this.name = "AdminForbiddenError";
    this.capability = capability;
  }
}

export function assertCapability(actor: AdminActor, capability: Capability): void {
  if (!hasCapability(actor.role, capability)) {
    throw new AdminForbiddenError(capability);
  }
}
