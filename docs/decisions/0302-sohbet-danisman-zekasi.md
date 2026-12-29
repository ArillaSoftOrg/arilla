# 0302 — Sohbet danışman zekâsı: kanıtlı sonuç değerlendirmesi (9. görev)

> Karar 0348 ile değişti: danışman ürünlerden sonra değil, cevabın parçası olarak önce gösterilir; süre sınırı 8 sn.

**Tarih:** 13 Aralık 2026 · **Durum:** kabul edildi (kod); canlı açılış `CHAT_ADVISOR=on` VE `CHAT_ADVISOR_USERS` listesiyle, varsayılan KAPALI (eski `CHAT_ANALYSIS` bayrağı etkisizdir).
**İlişkili:** 0203/0211 (sonuç cevabı), 0234 (analiz; bu karar onun yerine geçer), 0201 (modelsiz değerlendirme),
0293/0297/0301 (Product Intelligence: özellik, kimlik, açıklama).

## Kök neden analizi (kodla doğrulandı)
AI neden kısa ve mekanik? Hipotezler ve sonuçlar:
1. **Model arama turunda sonuçları hiç görmüyordu (ASIL NEDEN).** Niyet yorumlama aramadan ÖNCE tek çağrıdır. Sonuç sonrası model
   değerlendirmesi olan `analysis.ts` (0234) yazılmıştı ama **hiçbir yerden çağrılmıyor ve `ChatAnalysisBlock` hiçbir yerde
   çizilmiyordu**: bağlantı, 6 Aralık'taki okuma düzeni değişikliğinde (#492, karar 0251) `chat-results.tsx`'ten düşmüştü.
   Arama turunda ekrandaki tek "değerlendirme" `result-commentary.ts`'in modelsiz kalıp cümleleridir (fiyat aralığı, mağaza sayısı).
2. **Sonuç cevabı yalnız dar bir regex'le açılıyordu** (`looksLikeResultQuestion`: hangisi/fark/öner...). Normal aramada çalışmaz.
3. **Veri yetersizliği:** `ResultFact` yalnız başlık, marka, mağaza, fiyat, teklif sayısıydı (≤8). Özellik, açıklama, kimlik, varyant yoktu.
4. **Talimat ve doğrulayıcı danışmanlık dilini yasaklıyordu:** prompt "teknik özellik, performans, kalite... YAZMA" diyor; `answer.ts`
   `FORBIDDEN_TOPIC/INFERENCE` düzenli ifadeleri "kalite, performans, ideal, uyumlu, daha X, arıyorsan, deneyim, …abilen" gibi
   sözcükleri reddediyor; paragraf ≤400 karakter, ≤3 paragraf, toplam 1.900. Kanıt alanları yalnız 5 başlıkla sınırlı.
5. **Çıktı belirteci/şema:** niyet çağrısı 768, cevap çağrısı 1.536 belirteç; şema paragraf+alıntı (ürün seçimi/etiket/devam önerisi yok).
6. **Arayüz kısaltmıyor:** kök neden değil (cevap metni olduğu gibi çizilir).
7. **Sabit yedek cevaplar:** niyet çağrısı başarısızsa kalıp cümleler; ikincil.
Sonuç: yalnız prompt'u uzatmak sorunu çözmezdi; model sonuçları göremiyor, ürünler hakkında bilgisi yoktu ve doğrulayıcı dili yasaklıyordu.

## Karar
1. **Danışman çağrısı yeniden bağlandı ve genişletildi** (`analysis.ts`, ikinci ve son çağrı; niyet + danışman ≤2; `chat_turn.model_calls<2`,
   günlük ve kullanıcı başına saatlik tavan, `api_usage`, 20 sn, hata = hiçbir şey gösterme). Sonuçlar gösterildikten sonra `after()` ile
   çalışır; ürün ızgarası beklemez. CLAUDE.md kural 1 istisna listesi güncellendi (önce kural, sonra kod).
2. **Kanıt bağlamı v2** (`advisor/evidence.ts`): katalog kartı + varsa `product_attribute` (kesin/aralık/alternatif/sınır anlamıyla),
   temizlenmiş `source_product_description` (güvenilmeyen veri: talimat benzeri satırlar atılır, çelişkili açıklama verilmez),
   `source_product_identity` (doğrulanmış model kodu, konfigürasyon, belirsizlik bayrakları). Mevcut tablolar okunur; yazılmaz; paralel
   sistem yok. Her bilgi bir `ref` ile adreslenir. `evidence_tier` (`title_only | partial | rich`) derinliği belirler: üretimde zengin kanıt
   azdır ve her ürünün zengin veriye sahip olduğu varsayılmaz.
3. **Dinamik strateji** (`advisor/strategy.ts`, deterministik): kullanıcı "karşılaştır" demese de normal aramada değerlendirme yazılır;
   `maxPicks` kanıt düzeyine göre 2–4 (karşılaştırmada +1); atlanır: filtre/sıralama aksiyonu, <3 ürün, açık "kısa" isteği, tek modelin ilanları.
4. **Kanıt-iddia doğrulayıcı** (`advisor/validate.ts`) yasak kelime yaklaşımının yerine geçer: dil serbest; ürüne özgü her cümle bir kanıt adresine
   bağlı ve alıntı kanıt metninde BİREBİR; rakamlar alıntıda; risk sözcükleri (FPS, pil ömrü, kalıcılık, dayanıklılık, soğutma, garanti,
   stok, kargo, güncellik, uyumluluk, malzeme...) yalnız kanıtın kendisinde geçiyorsa; ürün kimliği ve fiyat sunucudan eklenir (model üretmez);
   üstünlük etiketleri aday kümeye karşı HESAPLANIR (bütçe/en düşük, kapasite, kompakt, performans, fiyat/performans); tutmazsa etiket nötrleşir;
   genel tavsiye ürün adı/marka/rakam içeremez; özet yalnız küme olgularını söyler. Geçmeyen parça atılır, hiçbir şey geçmezse gösterilmez.
5. **Dinamik etiketler ve devam önerileri** modelden gelir (sabit liste yok), yukarıdaki doğrulamadan geçer; devam önerisi tıklanınca sohbet
   kutusunun gönderme akışına iletilir. Üstünlük iddiaları "gösterilen N ürünle sınırlı" notuyla sunulur.
6. **Arayüz:** mevcut tasarım dili; değerlendirme bloğu ızgaranın üstünde sabit yükseklikli yer tutucuyla (ızgara kaymaz), öne çıkanlar mobilde tek,
   ≥640 px iki sütun; strateji atladığında yer tutucu hiç çizilmez.

## Canlı doğrulama düzeltmeleri (14 Aralık)
- **Devam soruları ve araştırma yönlendirmesi:** Araştırma ön süzgeci ("neden", "öner", "fark", "?") gösterilen ürünler hakkındaki her soruyu
  yönlendiriciye gönderiyordu; "ilk önerdiğin neden daha iyi?" haricî araştırma başlatıyor ve ızgaranın ilk ürününü alıyordu. Artık haricî kaynak
  istenmeyen (`asksExternalInfo`) ve bekleyen araştırma sorusunun cevabı olmayan sorular önce ürün gerçekleriyle cevaplanır; yorumlayıcı cevap
  yazarsa yönlendirici çağrılmaz (tur başına ≤2 çağrı korunur). Yönlendiriciye giden `shown` listesi danışman sırasıyladır.
- **Kişisel veri süzgeci yanlış alarmı:** Model kodu kipinde harfsiz rakam grupları tüm metin boyunca toplanıyordu ("81855 TL RTX 5070 2.4GHz" →
  `id_like`). Bölünmüş kimlik/telefon/IBAN yan yana gruplardır: koşu başına en çok 8, harfsiz tüm rakamlar için ayrıca 24. Gerçek koruma gevşetilmedi.
- **Netleştirme cevabından sonra ürün kaybı:** "Laptop soğutucu" + "Atla" sorguyu "oyuncu"ya indirgiyordu; istek metninin içerik sözcüğü yeni sorguda
  yoksa istek metni başa eklenir (`anchorQueryToTopic`).
- **Aday seçimi:** Danışmana giden 8 adaydan neredeyse aynı ilanlar (başlık Jaccard ≥ 0,8, aynı sayısal sözcükler) atılır.
- **Cevap doğrulayıcı:** 5+ harfli büyük harf sözcük ürün adında aynen geçiyorsa (NVIDIA, WUXGA) "bağırma" sayılmaz; yedek özet kapsamını söyler.

## Bilinen sınırlar
- Doğrulayıcı alıntının varlığını ve risk sözcüklerini denetler; alıntının cümleyi anlamsal olarak tamamen desteklediğini garanti etmez.
- Üretimde yapılandırılmış kanıt yalnız 31 referans üründe vardır; diğerlerinde değerlendirme `title_only` derinliğindedir.
- Çok turlu ürün hafızası ve "önceki ürüne dön" için mevcut 0270 ürün atıfları ve 0271–0272 karşılaştırma yolu kullanılır; yeni ürün çözümleyici kurulmadı.
