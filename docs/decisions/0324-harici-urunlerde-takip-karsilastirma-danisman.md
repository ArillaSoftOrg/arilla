# 0324 — Harici (canlı internet) ürünlerde takip, karşılaştırma ve danışman (TASLAK)

**Durum:** TASLAK, yerel olarak uygulandı; AI danışman bağlantısı (madde 7) ürün sahibi tarafından onaylandı (2026-12-19), CLAUDE.md kural 1 dar istisnası yazıldı. Üretim bayrakları KAPALI: `CHAT_LIVE_SEARCH`, `CHAT_LIVE_OUTBOUND`,
`CHAT_LIVE_ADVISOR`, `LIVE_SHOPPING_*`. Hukuki onay (0323) yoktur ve varsayılmaz.
**İlişkili:** 0322, 0323, 0302 (danışman), 0268/0272 (karşılaştırma), CLAUDE.md kural 1, 3, 9.

## Karar
Ayrı bir yapay zekâ sistemi kurulmadı; mevcut altyapı genişletildi.

1. **Kimlik ayrımı.** Katalog `{kind:"catalog", productId}`, harici `{kind:"live", ref:"lr_…"}` (`CompareId`). Sahte `productId` ve
   `offer_id` yok: `ProductEvidence.productId` ve `AdvisorPickView.productId` harici ürünlerde `null`, `source:"live_web"` ve
   `liveRef` taşır. Danışman sırası (`reorderByPicks`) ve kart bileşeni `null` kimliği atlar.
2. **Takip turu (modelsiz, sağlayıcısız).** `live-followup.ts` (saf) + `live-followup-turn.ts`: "ilk ikisini karşılaştır",
   "katalogdaki ilk ile internetteki ikinciyi karşılaştır", "hangisini almalıyım", "hangisi daha ucuz", "siyah olanları göster",
   "3000 TL altında olsun". Süzgeçler asıl sonuç görünümüne birikir. Mesajda yeni ürün adı varsa takip sayılmaz (yeni arama/katalog).
3. **Bağlam.** Takip yalnız sohbetin SON asistan bloğu internet sonucuysa çalışır; araya katalog araması/soru girdiyse bağlam
   katalogdadır ve eski internet sonucu geri çağrılmaz.
4. **Yeni arama yok.** Takip sağlayıcıya gitmez (testle: fetch sayısı ve `api_usage` değişmez). Veri yetersizse otomatik canlı arama
   başlatılmaz; kullanıcıya yeniden aramayı kendisinin isteyebileceği söylenir.
5. **Uydurma yok.** Karşılaştırma olguları yalnız başlıktan çıkar (kapasite, hacim, renk, sınıf, model işareti); başlıkta olmayan
   "bilinmiyor" yazılır. Fiyat farkı sunucuda hesaplanır. Teknik özellik/stok/yorum yoktur ve notla söylenir; "en iyi" ilan edilmez.
   Katalog fiyatı (güncel kayıt) ile internet fiyatı (liste, doğrulanmamış) ayrı güvenle gösterilir.
6. **Süre.** İçerik oturum kaydındadır (0323, mutlak 30 dk) ve görünümün KALAN ömrüyle yazılır. Süre dolunca "süresi doldu" denir;
   eski sonuçlar güncelmiş gibi kullanılmaz. Mesaj yükü (veritabanı) yalnız referans, tür ve durum taşır.
7. **Yapay zekâ değerlendirmesi** (`live-advisor.ts`, sohbet akışına BAĞLI, bayrak KAPALI): modele yalnız kullanıcı değerlendirme/tavsiye
   istediğinde gidilir ("hangisini almalıyım", "en mantıklı seçenek", "karşılaştır ve öner", "katalogdakilerle birlikte").
   Fiyat/bütçe/renk/olgusal karşılaştırma ve süzgeç modelsizdir (testle: model ve bütçe ayırma sayısı 0). Mevcut altyapı:
   `chooseStrategy`, `advisorRequestBody`, katı şema, `validateAdvisor` (kanıt-iddia), `usageRows` (`api_usage`, başarısız deneme dahil),
   günlük + kullanıcı başına saatlik tavan, 20 sn, `maxAttempts: 1` -> tur başına EN FAZLA 1 çağrı (turda yorumlayıcı çağrısı yoktur).
   Danışmanlıkta SerpApi çağrılmaz. Kanıt `title_only`: başlık, mağaza, listedeki fiyat; katalog ürünü gerçek `productId`, harici
   `productId: null` + `liveRef`; modele `source` ve `flags` (`price_listed_unverified`, `title_untrusted`) gider, ham `lr_…` gitmez.
   Başlık/mağaza adı güvenilmeyen veridir: URL/etiket/denetim karakteri atılır, talimat benzeri kalıptan sonrası kesilir; istem ek
   kural içerir (`LIVE_ADVISOR_EXTRA_INSTRUCTIONS`). Çıktı yalnız oturum kaydına (kalan ömürle). Kapalı/tavan/hata/doğrulanamayan
   çıktıda dürüst "hazırlanamadı" notu ve modelsiz özet. Katalog ürünleri için zengin kanıt (`loadEvidence`: özellik, kimlik) bu
   turda KULLANILMADI; karma değerlendirmede katalog da başlık düzeyindedir.

## Karar bekleyen
- Kural 1 dar istisnası CLAUDE.md'ye yazıldı; üretimde `CHAT_LIVE_ADVISOR` ve `CHAT_ADVISOR_USERS` açılması ayrıca onay ister.
- Katalog ürünlerinin zengin kanıtla (`loadEvidence`) karma değerlendirmeye katılması.
- Katalog kartı düğmesiyle (compare aksiyonu) harici ürün seçme: sayısal kimlik ister, yapılmadı.

## Reddedilen
Harici ürüne sayısal/sahte kimlik vermek; takip için yeniden arama yapmak; süresi dolan sonucu önbellekten sürmek.

## Ek: üretimde açılış (30 Aralık 2026)

Kullanıcı hukuki onay verdi; `CHAT_LIVE_ADVISOR=on` üretim `web.env` dosyasına eklendi. `CHAT_ADVISOR_USERS=*`
olduğu için ayrı pilot olmadan tüm hesaplara açıktır. 0324'ün diğer sınırları (yalnız açık tavsiye isteği,
≤30 dk oturum kaydı, veritabanına yazım yok, tavanlar) değişmedi. Geri alma: satır silinir (yedek
`web.env.bak-live-advisor`) ve `web` yeniden oluşturulur. Açılış sırasında canlı sonuçla gerçek sohbet testi
yapılamadı (hesabın günlük canlı arama hakkı doluydu).
