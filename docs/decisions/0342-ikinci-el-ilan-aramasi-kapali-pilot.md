# 0342 — İkinci el ilan araması: kapalı pilot

**Durum:** Kapalı pilot (yalnız listedeki hesaplar). Herkese açma KAPALI: ilan sitelerinden ticari kullanım izni yok.

## Karar

- Bayrak `CHAT_SECONDHAND=on` + `CHAT_SECONDHAND_USERS` (hesap kimlikleri; `*` kabul edilmez). Ayrıca mevcut canlı
  arama kapıları (`CHAT_LIVE_SEARCH`, `LIVE_SHOPPING_ENABLED`, çıkış için `CHAT_LIVE_OUTBOUND`, `CHAT_LIVE_USERS`).
- Mesajda "ikinci el / 2. el / kullanılmış" geçince model çağrılmadan SerpApi ORGANİK araması yapılır. İlan siteleri
  açılmaz, taranmaz.
- Kaynak kategoriye göre: elektronik, mobilya ve diğer → Sahibinden, Letgo; moda → Sahibinden, Dolap, Letgo.
- Yalnız doğrudan ilan yolu (`/ilan/`, `/item/`, `/urun/`) kabul edilir. Başlık ürün sözcüklerinin tümünü taşımalı;
  aksesuar/parça düşer. Görsel gösterilmez.
- Fiyat yalnız ilan başlığında tek tutar varsa; aksi hâlde "Fiyatı ilanda gör". Açıklama metni hiç alınmaz
  (ölçümde başka ürüne ait fiyat taşıdı; kişisel veri olabilir).
- Sonuçlar kataloğa ve veritabanına yazılmaz: ≤ 30 dk oturum kaydı, mesajda opak referans (0323 deseni).
- Çıkış `/git/x/...` üzerinden `external_click` yazar. Migration olmaması için `provider = serpapi_google_shopping`
  kullanılır; kaynak `seller_host`'tan ayrılır.
- Maliyet: site başına 1 kredi (arama başına 2–3). Sistem tavanları aynı; kişi başı kredi penceresi 3 katıdır
  (kişi başı ARAMA sayısı alışveriş aramasıyla aynı). Sohbet başına 3 ilan araması.

## Ölçüm (2026-12-29, 6 sorgu, site başına 6 kredi)

166 sonucun tamamı doğrudan ilan adresiydi. Eşleşme: Sahibinden 55/56, Letgo 48/56, Dolap 19/54 (moda 18/18,
diğer 1/36). Yapılandırılmış fiyat yoktu. Güncellik ve satılma durumu doğrulanmadı.

## Açık / yayın öncesi şart

- Dolap koşulları izinsiz kopyalama ve yayımlamayı yasaklıyor; Letgo kuralları otomatik toplamayı sınırlıyor;
  Sahibinden koşulları okunamadı. SerpApi koşullarında gösterim hakkı veren madde bulunmadı.
- Herkese açmadan önce yazılı izin/ortaklık, aydınlatma metni ve yeni karar gerekir.

## Reddedilen

- İlan sitesine "orada ara" bağlantıları (ürün sahibi istemedi); ilan sayfalarını tarayıp fiyat/görsel almak.

## Ek 1 (2026-12-30): izinler ve görsel

- Ürün sahibinin bildirimi: Letgo, Dolap ve Sahibinden'den yazılı izin alındı; fotoğraf ve fiyat gösterimini kabul
  ediyorlar; API vermiyorlar. İzin belgeleri depoda değildir.
- İlan kartında arama sonucunun küçük görseli gösterilir (Google önbelleği ya da SerpApi görsel yolu), sunucu
  aktarımıyla; ilan sayfası açılmaz. Arama sonucunda görsel yoksa kart görselsizdir.
- Açıklama metninden fiyat yine alınmaz. Her ilanın gerçek fiyatı ve fotoğrafı için ilan sayfasının okunması gerekir;
  bu ayrı karar ister (otomatik erişim izni ve sunucumuzun engellenmemesi).
- Pilot kapalı kalır; herkese açma ayrı karar.

## Ek (30 Aralık 2026): herkese açılış

- Karar: özellik oturum açmış tüm hesaplara açılır (`CHAT_SECONDHAND_USERS=*`). `*` artık kabul edilir.
- Gerekçe: ürün sahibi Sahibinden, Letgo ve Dolap'tan yazılı izin aldığını bildirdi (API yok). İzin metni depoda değildir.
- Kapsam değişmedi: ilan sayfası okunmaz; fotoğraf ve fiyat yalnız arama sonucunda varsa gösterilir.
- Organik aramanın zaman aşımı 12 sn'den 18 sn'ye çıktı (Sahibinden çağrıları 12 sn'de kesiliyordu).
- Bilinen risk: SerpApi günlük sistem tavanı canlı alışverişle ortaktır; tavanlar gevşetilmedi.
- Geri alma: `CHAT_SECONDHAND_USERS=1` ya da `CHAT_SECONDHAND=off` ve web servisini yeniden oluşturmak.
- Fiyat bilinmiyorsa "Fiyatı ilanda gör" yazılmaz; fiyat satırı boş kalır (ürün sahibi isteği, 30 Aralık).
