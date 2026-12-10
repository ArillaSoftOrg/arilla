# 0273 — Sohbet içinde otomatik araştırma

## Karar

Ayrı mod olmadan, asistan gerekli gördüğünde normal sohbet turunun ardından bir **araştırma koşusu**
çalıştırır: sorgu planı → web araması → kaynak seçimi → sayfa okuma → bilgi çıkarma → uzlaştırma →
sentez → doğrulama. Motor `packages/core/src/research/` içindedir.

- Arama: sağlayıcıdan bağımsız adaptör; Perplexity Search ve Linkup ölçümle kıyaslanır.
- Model: Gemini. Yorum çağrısı değişmez; koşu içinde plan/sentez ve çıkarma/doğrulama modelleri ayrıdır.
- Kanıt: yalnız üretici, bağımsız inceleme ve topluluk sayfaları. Perakendeci sayfaları kanıt olmaz
  (tıklama kaydı kuralı ve fiyat güvenilirliği); fiyat katalogdan gelir.
- Sayfa robots kurallarına uyularak okunur, güvenilmeyen veri sayılır ve saklanmaz. Saklanan: adres,
  başlık, çıkarılan bilgi, kısa alıntı. Bu okuma katalog toplama kaynağı değildir.
- Bir bilgi ancak alıntısı sayfada aynen geçiyor ve aynı bölümde model kimliği doğrulanıyorsa kabul edilir.
  Rapor yalnız kabul edilmiş bilgilere atıf yapar.
- Bütçe: test aşamasında günde 5 USD (model ve arama ücretleri). Kullanıcı başına yeni kota yok.
- Koşu başına en fazla 14 model çağrısı ve 2 arama turu.

## Durum

Faz 0: yalnız yerel deneme (`scripts/research-spike.ts`). İstek yolunda ve üretimde çağrılmaz.
Üretime açmak için `CHAT_RESEARCH` bayrağı, izin listesi, aydınlatma metni ve `RESEARCH_LEGAL_APPROVED` gerekir.

## Reddedilenler

Google Search temellendirme (sonucu analiz etmek, saklamak ve birleştirmek yasak), Brave (saklama ve türev
yasak), Exa (türev yasak), Tavily (girdiyle eğitim hakkı); ayrı "derin araştırma" modu; planlayıcı pilotundaki
ek katalog araması yelpazesi.
