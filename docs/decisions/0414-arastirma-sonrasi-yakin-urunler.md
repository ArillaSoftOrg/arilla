# 0414: Araştırma bir modeli anlattı ama katalogda yok: özelliklerle yakın ürünler

Durum: kabul (ilk aşama: yalnız katalog). Google Shopping ile birleştirme ayrı aşama, ölçülmeden açılmaz.

## Gözlem

2 Ocak 2027 canlı sohbet: "Tyler Durden kombininin ürünleri lazım" → araştırma Oliver Peoples 523'ü anlattı, altında yalnız
"doğrulanmış satış bağlantısı bulunmuyor" notu kaldı, hiç ürün yoktu. Yedek blok ("aramana yakın seçenekler") yalnız
mesajın arama niyeti varsa çiziliyordu; araştırma cevabı arama niyeti taşımaz.

## Karar

- Aranan modellerin hiçbiri katalogda yoksa ve turun ürün türü (`constraints.category`) biliniyorsa, katalogda o TÜR aranır
  (mevcut `searchByIntent`, tür denetimi, aksesuar/parça kuralları dahil).
- Aday sırası araştırmanın doğrulanmış özellikleriyle belirlenir: yalnız kaynak alıntılı `spec` bilgilerinin değerleri
  (renk, malzeme, biçim); rakamlı (ölçü/model kodu), ürün adında geçen ve 4 harften kısa sözcükler atılır. Özellikler aramayı
  DARALTMAZ, yalnız sıralar (zorunlu kelime olsaydı sonuç kalmazdı). `secondaryTerms` kullanılmadı: o terimi taşıyan
  başlıkları SONA iter (ters etki).
- Karakter, film ve model adı sorguya girmez. Tür bilinmiyorsa tahmin edilmez, yakın ürün gösterilmez.
- Karar çekirdekte (`research-similar.ts`), web ve mobil aynısını çizer. Başlık: "Birebir eşleşme yok, en yakınlar".

## Bu aşamada YOK (ayrı karar, ölçüm sonrası)

Katalog ile Google Shopping'i tek listede birleştirip uygunluğa göre seçmek. Otomatik Shopping kotaları (kişi günü 2,
sohbet 2, sistem günü 6) ve sağlayıcı değişmedi; yeni otomatik tetikleyici açılmadı. Önce gölge ölçüm gerekir.

## Reddedilenler

- Özellikleri zorunlu sorgu kelimesi yapmak: Türkçe özellik sözcüğü İngilizce AliExpress başlığında geçmez, sonuç boş kalır.
- Ürün adıyla aramak: zaten "katalogda yok" sonucunu veren arama.
