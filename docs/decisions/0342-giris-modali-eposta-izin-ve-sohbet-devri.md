# 0342 — Giriş modalı: e-posta seçeneği, pazarlama izni, yasal not ve misafir aramasının devri

**Tarih:** 29 Aralık 2026 · **Durum:** kabul edildi · Kısmen değiştirir: 0204 ("girişliyse konuşma başlatma").

## Karar

1. Modalda Google ve Apple'ın altında "E-posta ile devam et" vardır ve mevcut `/giris/eposta`
   (karar 0150) akışını `next` ile açar. Yeni kimlik doğrulama sistemi yoktur.
2. Modalda pazarlama e-postası kutusu **işaretsiz** gelir. Aynı `marketing_email` izni ve aynı
   `eposta_secimi` çerezi kullanılır; değer `m1`/`m0`, metin sürümü `signup-email-modal-v1`.
   Yalnız yeni hesapta yazılır. `/giris` panelindeki kutu karar 0330 gereği değişmedi.
3. Modalın altında yasal not (Kullanım Koşulları, Gizlilik Politikası) vardır; `/giris/kayit` ile
   aynı bileşendir.
4. Misafir aramasından giriş yapan kullanıcı sonuç görmüşse sohbet **gördüğü cevapla** açılır:
   tam mesajı (netleştirme cevaplarıyla) ve aynı adımlardan yeniden kurulan sonuç bloğu. Model
   çağrılmaz; yapay zekâ takip mesajında devreye girer. Sonuç görmemişse tam mesaj normal sohbet
   turuna gider.
5. Modal `document.body`'ye taşınır (sohbet giriş animasyonunun `transform`'u konumu bozuyordu).
6. Dönüş yolu: `/?` ile başlayan yollar 2048 karaktere kadar korunur (diğerleri 512). Şifre
   sıfırlama ve sağlayıcı hatası dönüşleri `next`'i kaybetmez.

## Gerekçe

Girişten sonra derlenmiş metin modele gidiyor, bütçe kayboluyor ve kullanıcı gördüğünden farklı
sonuçlar görüyordu.

## Sınırlar

Sonuç bloğu kayıtlı ürün listesi değil, sorgunun yeniden çalıştırılmasıdır; katalog değişirse
değişir. Kutuyu işaretleyip doğrulama bağlantısını başka tarayıcıda açanın izni yazılmaz
(varsayılan: izin yok). Mevcut hesapla giriş yapanın izni bu kutudan değişmez.

## Reddedilen alternatif

Girişte aynı sorguyu yapay zekâya yeniden göndermek: gösterilen ürünler korunmaz. Ürün kimliklerini
saklayan yeni mesaj türü: migration ve ayrı çizim yolu gerektirir.

E-posta ile kayıtta kullanıcı `/giris/kayit` sayfasındaki kutuyu (modaldaki seçimi taşır) son kez
görür; kaydedilen metin sürümü o sayfanınkidir. `signup-email-modal-v1` Google/Apple ile modaldan
açılan hesaplarda yazılır.
