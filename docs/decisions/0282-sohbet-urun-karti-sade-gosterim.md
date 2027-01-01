# 0282 — Sohbet ürün kartı: sade gösterim, kısa gösterim başlığı, doğrulama rozeti

## Karar

Sohbetteki ürün kartları (`ProductCard` `quiet`, karar 0274) kompakt ve görsel odaklı hâle getirilir:

- **Kutu yok.** Yalnızca görsel alanında ince `--line` kenarlığı ve 18 px köşe; kartın gövdesi zemine hizalı.
- **Sıra:** görsel, satıcı adı (+ doğrulama rozeti), ürün adı, fiyat. Ayrı marka satırı yok.
- **Ölçüler:** görsel–metin ~6 px, satırlar arası 2 px; satıcı 12 px normal `--ink-muted`; ad 13 px (`--text-meta`)
  medium, tek satır, ellipsis; fiyat 17 px, 700.
- **Eylemler:** imleçli cihazda (`hover: hover`) favori ve ⋯ düğmeleri kart üstüne gelince/odaklanınca görünür;
  kayıtlı kalp (`aria-pressed="true"`) hep görünür. Dokunmatikte hep görünür (36 px + 4 px dokunma payı).
- Kapsam: `/sohbet` ızgaraları, alternatif/araştırma/cevap şeritleri, arama turu `ResultGrid`, paylaşılan sohbet.
  *(Bu kapsam sınırı karar 0399'un 1 Ocak 2027 genişlemesiyle kalktı: Keşfet, `/kaydettiklerim`, `/urun`
  ve internet kartları da ortak karta geçer.)*

## Gösterim başlığı

`packages/core/src/product/display-title.ts` (modelsiz, deterministik, kategoriden bağımsız). Veritabanındaki
başlık, embedding, sıralama ve eşleştirme verisi değişmez; tam başlık kartta `title` (tooltip) ve ürün sayfasında kalır.

1. **Temizlik:** emoji, pazarlama kalıpları (ücretsiz kargo, hızlı teslimat, garantili vb.) ve yalnız pazarlama
   içeren parantezler; art arda tekrar; BÜYÜK HARFLİ başlıkta güvenli Türkçe büyük/küçük harf (belirsiz ı/i
   içeren sözcüğe dokunulmaz); birim yazımı (`32 GB` → `32GB`); `RTX5070` → `RTX 5070`.
2. **Kısaltma** (yalnız temiz başlık 46 karakteri aşıyorsa): sondaki genel tür sözcükleri (kapalı liste), sonra
   sağdan sola bellek/depolama/çözünürlük/ekran jetonları. İlk üç jeton ve model kodu gibi harf+rakam jetonları korunur.
3. **Marka** başlıkta yoksa öne eklenir (genel "Diğer/Generic" değerleri hariç).
4. **Güvenlik:** aynı kümedeki iki FARKLI ürün aynı kısa başlığa düşerse ikisi de temiz başlığa, o da çakışırsa
   ham başlığa döner (ör. yalnız bellek farkı olan iki telefon). Temizlik başlığı tek jetona indirirse ham başlık.

## Doğrulama rozeti

`ProductCard` `sellerVerified` + `sellerVerifiedLabel` alır; ikisi birlikte yoksa rozet çizilmez. Rozet yalnız
**veri kaynağının doğrulandığını** söyler (kalite/satıcı garantisi değil; metin `CHAT_COPY.sellerVerified*`).
**Şu an hiçbir kart rozet almaz:** şemada güvenilir bir doğrulama alanı yok (`merchant.trust_score` varsayılan 50,
elle belirlenen sıralama sinyali; `source_type`/`affiliate_status` sözleşme türünü gösterir, doğrulama değil) ve
arama sonucu satırları satıcı özniteliği taşımıyor. Sahte doğrulama üretilmedi. Rozeti açmak için ayrı bir karar
gerekir: `merchant`'a açık bir doğrulama alanı (migration, yönetimden işaretleme) ve arama sonucuna taşınması.
İnternet araştırması sonuçları hiçbir koşulda rozet almaz.

## Reddedilen

- `trust_score` eşiğiyle rozet: varsayılan değer 50 ve sıralama için; doğrulama anlamı yok.
- Başlığı LLM ile kısaltmak: değişmez kural 1 (istek yolunda model yok).
- Örnekteki gibi model kodunu da atmak: varyantı ayırt eden bilgi kaybolur; korunur.
