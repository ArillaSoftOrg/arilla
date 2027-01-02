import type { Capability } from "@arilla/core";

export interface AdminNavItem {
  href: string;
  label: string;
  /** Menüde gösterme koşulu. Yetki DEĞİLDİR: her sayfa kendi yeteneğini ayrıca ister. */
  capability: Capability;
  /** Operatör için tek cümle: bu sayfa neyi cevaplar (bağlantı ipucu, konum yolu notu). */
  description: string;
  /**
   * Ortam bayrağına bağlı toplama kaynağı (`isSourceFlagEnabled`). Bayrak kapalıyken sayfa 404
   * döner; menü de bağlantıyı göstermez (karar 0118, 0221).
   */
  collectionSource?: string;
  /** Konum yolunda kendi adı olan alt yollar ("Yeni kampanya"). Menüde satır açmaz. */
  children?: readonly { href: string; label: string }[];
}

/** Menü satırı: bir ya da birkaç sayfa. Birden fazlaysa sayfada sekme olarak görünür. */
export interface AdminNavRow {
  label: string;
  description?: string;
  /** Sayfalar kendi bölüm sekmelerini taşıyorsa kabuk sekme çizmez. */
  ownTabs?: boolean;
  tabs: readonly AdminNavItem[];
}

export interface AdminNavGroup {
  label: string;
  items: readonly AdminNavRow[];
}

/**
 * docs/routes.md §Yönetim, karar 0055 ve 0083: gruplar operatörün işine göre (Y4-B1).
 * Adresler ve yetenekler değişmez; yalnızca gruplama ve adlar. Lig ve ManiPuan aktif menüde
 * değildir; sayfası (`/yonetim/lig`), kodu ve tabloları durur.
 */
export const ADMIN_NAV: readonly AdminNavGroup[] = [
  {
    label: "Genel bakış",
    items: [
      {
        label: "Genel bakış",
        tabs: [
          {
            href: "/yonetim",
            label: "Genel bakış",
            capability: "admin.access",
            description: "Şimdi dikkat isteyenler ve temel sayılar.",
          },
        ],
      },
    ],
  },
  {
    label: "Kullanıcı yönetimi",
    items: [
      {
        label: "Hesaplar",
        tabs: [
          {
            href: "/yonetim/kullanicilar",
            label: "Hesaplar",
            capability: "users.read",
            description: "Hesap arama ve ayrıntısı.",
          },
        ],
      },
      {
        label: "Gelen kutusu",
        tabs: [
          {
            href: "/yonetim/mesajlar",
            label: "Gelen kutusu",
            capability: "messages.read",
            description: "İletişim ve geri bildirim mesajları; durum ve öncelik.",
          },
        ],
      },
      {
        label: "Formlar",
        tabs: [
          {
            href: "/yonetim/formlar",
            label: "Formlar ve anketler",
            capability: "forms.manage",
            description: "Kullanıcı anketleri ve yanıtları.",
            children: [{ href: "/yonetim/formlar/yeni", label: "Yeni form" }],
          },
        ],
      },
      {
        label: "E-posta",
        // Sayfalar kendi bölüm sekmelerini taşır; kabuk ayrıca sekme çizmez.
        ownTabs: true,
        tabs: [
          {
            href: "/yonetim/eposta",
            label: "E-posta",
            capability: "email.manage",
            description: "Kampanyalar, otomatik e-postalar, şablonlar ve gönderim ayarları.",
          },
          {
            href: "/yonetim/kampanyalar",
            label: "Kampanyalar",
            capability: "marketing.manage",
            description: "Pazarlama e-postası taslakları ve gönderimleri.",
            children: [{ href: "/yonetim/kampanyalar/yeni", label: "Yeni kampanya" }],
          },
        ],
      },
    ],
  },
  {
    label: "Analitik",
    items: [
      {
        label: "Ziyaretçi trafiği",
        tabs: [
          {
            href: "/yonetim/trafik",
            label: "Google Analytics",
            capability: "traffic.read",
            description: "GA4: ziyaretçi, oturum, kanal, sayfa, cihaz, konum (rızalı örneklem).",
          },
          {
            href: "/yonetim/analitik",
            label: "Umami",
            capability: "traffic.read",
            description:
              "Umami: ziyaretçi, kaynak, kampanya, ülke, cihaz, tarayıcı (rızalı örneklem).",
          },
        ],
      },
      {
        label: "Kullanıcı yolculuğu",
        tabs: [
          {
            href: "/yonetim/yolculuk",
            label: "Kullanıcı yolculuğu",
            capability: "analytics.read",
            description: "Kayıt, rıza oranı, arama ve rızalı huni örneklemi (toplamlar).",
          },
        ],
      },
      {
        label: "Gelir",
        tabs: [
          {
            href: "/yonetim/affiliate",
            label: "Affiliate",
            capability: "affiliate.read",
            description: "Mağaza çıkışları, affiliate kapsamı ve ağ raporundan dönüşümler.",
          },
        ],
      },
      {
        label: "Raporlar",
        tabs: [
          {
            href: "/yonetim/raporlar",
            label: "Raporlar",
            capability: "reports.read",
            description: "Dönemlik kullanım raporu: numaralı kayıt, PDF ve CSV.",
          },
        ],
      },
      {
        label: "Veri zekâsı",
        tabs: [
          {
            href: "/yonetim/veri-zekasi",
            label: "Veri zekâsı",
            capability: "data.read",
            description:
              "Toplanan olaylar, anonim veri setleri, kalite raporu ve dahili dışa aktarım.",
          },
        ],
      },
    ],
  },
  {
    label: "Katalog",
    items: [
      {
        label: "Ürünler",
        tabs: [
          {
            href: "/yonetim/katalog/urunler",
            label: "Ürünler",
            capability: "catalog.read",
            description: "Kanonik ürünler ve teklifleri.",
          },
          {
            href: "/yonetim/katalog/teklifler",
            label: "Teklifler",
            capability: "catalog.read",
            description: "Mağaza teklifleri; eşleşmemişler dahil.",
          },
        ],
      },
      {
        label: "Mağazalar",
        tabs: [
          {
            href: "/yonetim/magazalar",
            label: "Mağazalar",
            capability: "merchant.read",
            description: "Mağaza listesi, feed ayarı ve açma/kapama.",
          },
        ],
      },
      {
        label: "Eşleştirme",
        tabs: [
          {
            href: "/yonetim/eslestirme",
            label: "Onay kuyruğu",
            capability: "matching.review",
            description: "İnsan onayı bekleyen eşleştirme adayları.",
          },
          {
            href: "/yonetim/eslestirme/gecmis",
            label: "Geçmiş",
            capability: "matching.review",
            description: "Onaylanan ve reddedilen eşleştirmeler.",
          },
        ],
      },
      {
        label: "Katalog sağlığı",
        tabs: [
          {
            href: "/yonetim/katalog/kalite",
            label: "Kalite",
            capability: "catalog.read",
            description: "Eksik ya da çelişkili katalog verisi bulguları.",
          },
          {
            href: "/yonetim/katalog/siniflandirma",
            label: "Sınıflandırma",
            capability: "catalog.read",
            description:
              "Marka/kategori sınıflandırma işinin ilerlemesi, koşuları ve inceleme kuyruğu.",
          },
          {
            href: "/yonetim/seo",
            label: "SEO",
            capability: "catalog.read",
            description: "Sitemap uygunluğu ve indekslenebilirlik.",
          },
        ],
      },
    ],
  },
  {
    label: "Veri toplama",
    items: [
      {
        label: "Koşular ve beslemeler",
        tabs: [
          {
            href: "/yonetim/ingest",
            label: "Koşular",
            capability: "ingest.read",
            description: "Mağaza başına toplama koşuları ve hataları.",
          },
          {
            href: "/yonetim/ingest/beslemeler",
            label: "Beslemeler",
            capability: "ingest.read",
            description:
              "Affiliate beslemeleri, son aktarım, hata kayıtları, fiyat doğrulama ve kur.",
          },
        ],
      },
      {
        label: "Kaynak ve yayın",
        tabs: [
          {
            href: "/yonetim/katalog/toplama",
            label: "Kaynaktan toplama",
            capability: "catalog.write",
            description:
              "Tüm kaynaklar tek sayfada (Hepsiburada, Trendyol…): şablon, kota ve zamanlanmış toplama.",
          },
          {
            href: "/yonetim/katalog/yayin",
            label: "Yayın kotası",
            capability: "catalog.write",
            description:
              "Gece katalog işinin koşu başına yayına aldığı ürün sayısı (mağaza başına kota).",
          },
        ],
      },
    ],
  },
  {
    label: "Yapay zekâ",
    items: [
      {
        label: "Maliyet ve kota",
        tabs: [
          {
            href: "/yonetim/ai",
            label: "Maliyet ve kota",
            capability: "ai.read",
            description: "Model çağrısı, token, tahmini maliyet, kota ve sağlayıcı tavanı.",
          },
        ],
      },
      {
        label: "Model kalitesi",
        tabs: [
          {
            href: "/yonetim/ai/kalite",
            label: "Model kalitesi",
            capability: "ai.read",
            description:
              "Niyet, eşleştirme, görsel benzerlik ve arama değerlendirmesi; regresyon ve model hataları.",
          },
        ],
      },
      {
        label: "Geri bildirimler",
        tabs: [
          {
            href: "/yonetim/ai-geri-bildirim",
            label: "Geri bildirimler",
            capability: "feedback.chat.read",
            description: "Sohbet yanıtlarına verilen oylar, nedenler ve yorumlar.",
          },
        ],
      },
    ],
  },
  {
    label: "Arama kalitesi",
    items: [
      {
        label: "Arama tanısı",
        tabs: [
          {
            href: "/yonetim/arama/tani",
            label: "Metin",
            capability: "diagnostics.read",
            description: "Bir sorgunun nasıl çözüldüğü ve sonuçsuz aramalar.",
          },
          {
            href: "/yonetim/arama/gorsel",
            label: "Görsel",
            capability: "diagnostics.read",
            description: "Fotoğrafla arama yüklemeleri ve sonuçları.",
          },
          {
            href: "/yonetim/arama/link",
            label: "Link",
            capability: "diagnostics.read",
            description: "Link çözümleme istekleri ve hataları.",
          },
        ],
      },
      {
        label: "Sözlük",
        tabs: [
          {
            href: "/yonetim/sozluk",
            label: "Sözlük ve kurallar",
            capability: "dictionary.write",
            description: "Renk, kategori, marka ve eş anlamlı karşılıkları.",
            children: [{ href: "/yonetim/sozluk/kurallar", label: "Kurallar" }],
          },
        ],
      },
    ],
  },
  {
    label: "İçerik",
    items: [
      {
        label: "Trendler",
        tabs: [
          {
            href: "/yonetim/trendler",
            label: "Trendler",
            capability: "trends.manage",
            description: "Yayın, görünürlük, öne çıkarma ve sıra; gerekçe ve taze giriş ister.",
            children: [{ href: "/yonetim/trendler/yeni", label: "Yeni trend" }],
          },
        ],
      },
      {
        label: "Takip bağlantıları",
        tabs: [
          {
            href: "/yonetim/takip-baglantilari",
            label: "Takip bağlantıları",
            capability: "links.read",
            description: "Kısa adresler (örn. /ig), hedef, kampanya ve tıklama sayıları.",
          },
        ],
      },
    ],
  },
  {
    label: "Sistem sağlığı",
    items: [
      {
        label: "Durum ve işler",
        tabs: [
          {
            href: "/yonetim/islemler",
            label: "Durum",
            capability: "operations.read",
            description: "Partition, iş, boru hattı, KVKK ve maliyet denetimleri.",
          },
          {
            href: "/yonetim/islemler/isler",
            label: "İş koşuları",
            capability: "operations.read",
            description: "Python işleri ve zamanlanmış uçların koşu geçmişi.",
          },
        ],
      },
      {
        label: "Bakım",
        tabs: [
          {
            href: "/yonetim/bakim",
            label: "Bakım ve duyuru",
            capability: "maintenance.read",
            description: "Bakım modu, duyuru, etkilenen hizmetler ve işlem geçmişi.",
          },
        ],
      },
      {
        label: "Yapılandırma",
        tabs: [
          {
            href: "/yonetim/ayarlar",
            label: "Yapılandırma",
            capability: "config.read",
            description: "Etkin bayraklar, kotalar ve tavanlar; salt okunur, sırlar gizli.",
          },
        ],
      },
    ],
  },
  {
    label: "Güvenlik",
    items: [
      {
        label: "Denetim kaydı",
        tabs: [
          {
            href: "/yonetim/denetim",
            label: "Denetim kaydı",
            capability: "audit.read",
            description: "Yönetim eylemlerinin kaydı.",
          },
        ],
      },
    ],
  },
];

/** Menüdeki bütün sayfalar, düz liste. */
export function adminNavItems(): AdminNavItem[] {
  return ADMIN_NAV.flatMap((group) => group.items.flatMap((row) => row.tabs));
}

/**
 * Menü öğesi bu adresi kapsıyor mu. Genel bakış yalnızca tam eşleşmede;
 * diğerleri kendi alt sayfalarında da (`/yonetim/kullanicilar/<id>` →
 * Kullanıcılar). Önek eğik çizgiyle sınırlı: `/yonetim/katalog/urunlerx`
 * Ürünler sayılmaz.
 */
export function isNavItemActive(href: string, pathname: string): boolean {
  if (href === "/yonetim") return pathname === "/yonetim";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Etkin öğe: adresi kapsayanlardan EN ÖZEL olanı (en uzun `href`). Böylece
 * `/yonetim/eslestirme/gecmis` yalnızca "Eşleştirme geçmişi"ni,
 * `/yonetim/islemler/isler` yalnızca "İş koşuları"nı işaretler; üst öğe aynı
 * anda etkin görünmez.
 */
export function activeNavHref(hrefs: readonly string[], pathname: string): string | null {
  let best: string | null = null;
  for (const href of hrefs) {
    if (isNavItemActive(href, pathname) && (best === null || href.length > best.length)) {
      best = href;
    }
  }
  return best;
}
