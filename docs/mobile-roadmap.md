# Mobil yol haritası (ilk kararlı sürüm)

Son güncelleme: 31 Aralık 2026. Her aşama ayrı onayla başlar. App Store ve Play yayını bu planın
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
| 1 | Gerçek iPhone ve Android doğrulaması; giriş, kamera, galeri, mikrofon, mağazaya çıkış, çevrimdışı; gerçek sohbet kabulü (`mobile-acceptance-plan.md`) | Bekliyor; cihaza yükleme ve model çağrısı onay ister |
| 2 | Ortak ürün kartı (kaydet kalbi), sanallaştırılmış liste, yükleme iskeleti, küçük görsel türevleri, sistem paylaşımı, sohbet başlığı, yanıt kopyalama | Bekliyor |
| 3 | Sohbet ve keşif eşitliği: sonuç sıralama, alternatifler, oy, karşılaştırma takibi, Trendler vitrinleri, Keşfet'in tek derleyicisi (`mobile-parity.md`) | Bekliyor |
| 4 | Fiyat geçmişi (ilk sürüm hedefi); ardından fiyat ve stok alarmı, beden seçimi, sorun bildirme, Fiyatı Düşenler | Bekliyor |
| 5 | VoiceOver, TalkBack, büyük yazı, performans, ana akış için otomatik ekran testi | Bekliyor |

İlk kararlı sürüm: 0, renk standardı, 1, 2, 3, 5 ve Aşama 4'ün fiyat geçmişi kısmı.

## Açık doğrulamalar

- Android hiç çalıştırılmadı (SDK ve emülatör yok).
- Stoğu bilinmeyen teklif mobilde "Stokta yok" görünür; düzeltmek `/api/mobile/v1`'e alan eklemeyi
  gerektirir.
- Seçili çip gerçek sohbet sorusunda görülmedi; kullanım çubuğunun dolu hâli görülmedi.
