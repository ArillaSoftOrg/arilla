import { isProductOpen, readAppUrl } from "@arilla/core";
import type { MetadataRoute } from "next";

/**
 * docs/sitemap.md "robots.txt". Belgedeki listeye, aynı "giriş gerekli /
 * indekslenmemeli" gerekçesiyle `/kaydettiklerim`, `/alarmlar` (docs/
 * routes.md "Kullanıcı (giriş gerekli)" bölümünde `/gecmis`, `/hesap` ile
 * aynı grupta) ve `/api/` (Cron uçları) eklendi - belgenin kendi listesinde
 * unutulmuş görünüyor. `/giris` kökü taranabilir kalır ki kendi noindex
 * metadata'sı görülebilsin; callback/doğrulama alt yolları `/giris/` ile
 * taranmaz.
 */
/**
 * `PRODUCT_ACCESS` calisma zamaninda okunur; statik uretilirse derleme anindaki (kapali) deger
 * kalir ve bayrak acilinca robots.txt eski haliyle servis edilir. `sitemap.xml` ile ayni yol.
 */
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const appUrl = readAppUrl();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/git/",
        "/panel/",
        "/yonetim/",
        "/gecmis",
        "/hesap",
        "/ara",
        "/sohbet",
        // Karar 0256: paylasilan sohbet baglantilari yetkidir; taranmaz, ayrica noindex.
        "/paylas/",
        // Karar 0204: ana sayfada acilan ozel konusma ve arama turu taranmaz (parametresiz `/` taranir).
        "/*?s=",
        "/*?q=",
        "/kaydettiklerim",
        "/alarmlar",
        "/giris/",
        "/davet/",
        "/api/",
        // Eşleşmemiş teklif listesi ince içerik; ayrıca sayfada noindex (karar 0114).
        "/teklifler",
        // Lansman öncesi ürün kapalı: ürün yolları taranmaz (P2).
        ...(isProductOpen()
          ? []
          : ["/urun/", "/kesfet", "/firsatlar", "/fiyati-dusenler", "/trendler", "/erken-erisim"]),
      ],
    },
    ...(appUrl ? { sitemap: `${appUrl}/sitemap.xml` } : {}),
  };
}
