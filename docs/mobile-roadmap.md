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
| 1 | Gerçek iPhone doğrulaması; giriş, kamera, galeri, mikrofon, mağazaya çıkış, çevrimdışı; gerçek sohbet kabulü (`mobile-acceptance-plan.md`) | Sürüyor (yalnız iOS); gerçek sohbet turu ayrı onay ister |
| Android | Ayrı iş: SDK ve emülatör kurulumu, en az bir gerçek cihaz, A1–A9 adımları | Bekliyor; Mac'e SDK şimdilik kurulmaz |
| 2 | Ortak ürün kartı (kaydet kalbi), sanallaştırılmış liste, yükleme iskeleti, küçük görsel türevleri, sistem paylaşımı, sohbet başlığı, yanıt kopyalama | Bekliyor |
| 3 | Sohbet ve keşif eşitliği: sonuç sıralama, alternatifler, oy, karşılaştırma takibi, Trendler vitrinleri, Keşfet'in tek derleyicisi (`mobile-parity.md`) | Bekliyor |
| 4 | Fiyat geçmişi (ilk sürüm hedefi); ardından fiyat ve stok alarmı, beden seçimi, sorun bildirme, Fiyatı Düşenler | Bekliyor |
| 5 | VoiceOver, TalkBack, büyük yazı, performans, ana akış için otomatik ekran testi | Bekliyor |

İlk kararlı sürüm: 0, renk standardı, 1, 2, 3, 5 ve Aşama 4'ün fiyat geçmişi kısmı.

## Açık doğrulamalar

- Aşama 1 (1 Ocak 2027): geliştirme derlemesi iPhone 16'ya yüklendi. Cihaz üzerindeki adımlar, giriş,
  kamera, galeri, mikrofon ve gerçek sohbet henüz koşulmadı. Misafir ekranları iPhone 16
  simülatöründe açık ve koyu temada gezildi.
- Büyük yazı boyutunda ızgara fiyatı iki satıra bölünüyor ("439,99 / TL"); yazma alanında yer tutucu
  sarıyor ve simgeler hizasız kalıyor.

- Android hiç çalıştırılmadı (SDK ve emülatör yok).
- Mağaza tekliflerinde web ile iki stok farkı: `mobile-backend-handoff.md`.
- Seçili çip gerçek sohbet sorusunda görülmedi; kullanım çubuğunun dolu hâli görülmedi.
