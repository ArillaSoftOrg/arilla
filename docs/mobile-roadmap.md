# Mobil yol haritası (ilk kararlı sürüm)

Son güncelleme: 1 Ocak 2027. Her aşama ayrı onayla başlar. App Store ve Play yayını bu planın
parçası değildir.

## Ürün kararları

- Sol panel gezinmesi kalır; alt sekme çubuğu eklenmez.
- Ürün görselleri her kartta mat zemindedir.
- Renkler web ile aynı rol belirteçleridir (karar 0394).
- Fiyat geçmişi ilk sürüm hedefindedir. Fiyat alarmı, Fiyatı Düşenler ve anlık bildirim ilk sürümü
  engellemez.

## Aşamalar

| Aşama | İçerik | Durum |
|---|---|---|
| 0 | Başlık örtüşmesi, ortak ekran ve klavye yerleşimi, kütüphane ızgarası, mat zemin | Tamamlandı (#772) |
| Renk standardı | Design System 2.0 renk rolleri, seçili durum, uygulama temasının klavyeye uygulanması | Tamamlandı (#773) |
| 1 | Gerçek iPhone doğrulaması; giriş, kamera, galeri, mikrofon, mağazaya çıkış, çevrimdışı; gerçek sohbet kabulü (`mobile-acceptance-plan.md`) | Sürüyor (yalnız iOS); küçük sohbet turu koşuldu, elle yapılacak cihaz adımları bekliyor |
| Android | Ayrı iş: SDK ve emülatör kurulumu, en az bir gerçek cihaz, A1–A9 adımları | Bekliyor; Mac'e SDK şimdilik kurulmaz |
| 2 | Ortak ürün kartı (kaydet kalbi), sanallaştırılmış liste, yükleme iskeleti, küçük görsel türevleri, sistem paylaşımı, sohbet başlığı, yanıt kopyalama | Bekliyor |
| 3 | Sohbet ve keşif eşitliği: sonuç sıralama, alternatifler, oy, karşılaştırma takibi, Trendler vitrinleri, Keşfet'in tek derleyicisi (`mobile-parity.md`) | Bekliyor |
| 4 | Fiyat geçmişi (ilk sürüm hedefi); ardından fiyat ve stok alarmı, beden seçimi, sorun bildirme, Fiyatı Düşenler | Bekliyor |
| 5 | VoiceOver, TalkBack, büyük yazı, performans, ana akış için otomatik ekran testi | Bekliyor |

İlk kararlı sürüm: 0, renk standardı, 1, 2, 3, 5 ve Aşama 4'ün fiyat geçmişi kısmı.

## Açık doğrulamalar

- Aşama 1 (1 Ocak 2027): fiziksel iPhone'da modelsiz ekranlar iki temada ve sistem temasında (koyu) gezildi;
  kaydet/kaldır, yenileme, en alta kaydırma, klavye ve tema kalıcılığı çalıştı. Elle yapılacak adımlar
  (`mobile-acceptance-plan.md`) ve gerçek sohbet bekliyor.
- Büyük yazı (simülatör): 1,5 ölçek ve üstünde ızgara tek sütun, yazma alanı düğmelerin üstünde
  (#781). Kalanlar "Teknik borç"ta. Fiziksel cihazda doğrulanmadı.
- Giriş (simülatör): e-posta ile giriş çalıştı. Takılı kalan giriş tarayıcısı oturumu #784 ile
  bırakılıyor; Android ve fiziksel cihazda doğrulanmadı.
- Sohbet (simülatör, tek gönderim): 8,4 sn'de 5 ürün, soru ve araştırma yok. Çağrı sayısı ve maliyet
  ölçülmedi. Ürün isabeti: `mobile-backend-handoff.md` 4. madde.
- Çok satırlı yazıda ilk satır kutunun üst kenarına yapışıyor (düşük).
- Android hiç çalıştırılmadı (SDK ve emülatör yok).
- Mağaza tekliflerinde web ile iki stok farkı: `mobile-backend-handoff.md`.
- Seçili çip gerçek sohbet sorusunda görülmedi; kullanım çubuğunun dolu hâli görülmedi.

- Uygulamaya dönüş sayfası (`/mobil/giris`) lime (#785, karar 0398). Web şifre alanlarındaki
  Caps Lock göstergesi fiziksel klavyeyle, Safari'de ve iOS'ta denenmedi.
- #781 ve #784 main'dedir; kurulu uygulamaya ancak yeni bir derlemeyle ulaşır. Yeni derleme
  alınmadı.

## Teknik borç

- En büyük erişilebilirlik boyutunda (ölçek 3,57) başlık çubuğundaki "ManiCepte" taşıyor ve
  içerikle üst üste biniyor. Çözülmedi.
- Aynı boyutta başlık çubuğundaki avatar harfi kırpılıyor; "Keşfet" gibi ekran başlıkları
  taşıyor, büyük başlıklar ("Kaydettiklerim", karşılama) sözcük ortasından bölünüyor (1 Ocak 2027,
  simülatör; #789 kapsamında düzeltilmedi).
- Mobil ürün sayfasında yurt dışı teklifin kur tarihi ve TL karşılığı yok (`mobile-parity.md`, P1).
- Büyük yazıda klavye açıkken karşılama başlığı yazma alanının altında kalıyor (kaydırılabilir).
  Çözülmedi.
