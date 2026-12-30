# 0339 — Ölçüm ve gizlilik düzeltmeleri

**Tarih:** 29 Aralık 2026 · **Durum:** kabul edildi (ürün sahibi)

## Karar

- GTM/GA4 yalnızca analitik rızasıyla yüklenir; `GTM_LOAD_BEFORE_CONSENT` kaldırıldı. Rıza geri
  alınınca `ga-disable-<ID>` (`GA4_MEASUREMENT_ID`) ile istek durur ve `_ga` çerezleri tarayıcıda
  (üst alan adı dahil) silinir.
- GA4'e adres, yönlendiren ve başlık arındırılmış verilir (`gtag('set')`). `dataLayer`'a arama metni
  konmaz.
- Meta Pixel ürün sayfalarında çalışır: mağaza kodlu ürün slug'ı kamu yoludur. Site içi güvensiz
  yönlendiren betik görmeden arındırılır. Arama/sohbet adresindeki çıkış görsel isteğine `_fbp`/`_fbc`
  eklenerek bildirilir.
- GA4 panelinde "kullanıcı tarafından sağlanan veriler" otomatik toplama kapalı olmalıdır.

- Analitik rızası geri alınınca Clarity `stop` ile durdurulur.
- Clarity arama ve sohbet sayfalarında, serbest metinli adreslerde kayıt yapmaz (`isSafeForReplay`;
  adres arındırılamadığı için). Bedeli: bu sayfaların oturum kaydı ve ısı haritası yoktur (ürün
  sahibi onayı, 30 Aralık 2026).

## Gerekçe

Üretim ağ isteklerinde arama metni ve telefonun GA4'e gittiği, pikselin ürün sayfasında hiç
yüklenmediği ve `_ga` çerezinin geri çekmede kaldığı görüldü. GTM'deki adres temizleyici özel
JavaScript değişkeni CSP nedeniyle çalışmadığından arındırma depoda yapılır.

## Reddedilen alternatif

Arındırmayı GTM panelinde yapmak (CSP'ye `unsafe-eval` gerekir); rızasız çerezsiz ölçüm (Consent
Mode "advanced"): ürün sahibi rızasız hiçbir GA isteği istemiyor.
