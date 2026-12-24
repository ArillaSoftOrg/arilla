# SerpApi canlı alışveriş: hukuki değerlendirme taslağı (karar 0322-0324)

**Durum:** TASLAK. Hukuk görüşü DEĞİLDİR; hukukçuya sunulacak olgu ve soru listesidir. **Hiçbir onay verilmemiştir.**
`LIVE_SHOPPING_LEGAL_APPROVED` yalnız proje sahibi, aşağıdaki sorular yanıtlandıktan sonra elle açar. Bu belge onay yerine geçmez.

Tarih: 2026-12-24. Kaynaklar: SerpApi resmî sayfaları (`https://serpapi.com/legal`, `/pricing`, `/google-shopping-api`; "legal" sayfası
2026-08-27'de güncellenmiş). Standalone `/terms-of-service` ve `/privacy-policy` adresleri 404 verir; metin `/legal` altındadır.

## 1. SerpApi koşullarından çıkan olgular (sayfaların yazdığı kadarıyla)

| Konu | Sayfada yazan | Anlamı |
|---|---|---|
| Ticari kullanım / son kullanıcıya gösterim | Açık izin de yasak da YOK. Ürün başlığı, fiyat, mağaza adı, görsel hakkında hüküm yok. | Yazılı doğrulama gerekir. |
| Yeniden satış/çoğaltma | "reproduce, duplicate, copy, sell, resell or exploit any portion of the Service … without express written permission" (Koşullar bölüm 2) | Cümle hizmetin kendisini anlatır; sonuç verisini kapsayıp kapsamadığı belirsizdir. Yazılı izin istenmelidir. |
| Atıf (attribution) | Şart bulunmadı. | |
| Müşteri tarafı önbellek / veritabanı | Hüküm bulunmadı. (SerpApi'nin kendi önbelleği: 1 saat, önbellekten gelen arama sayılmaz.) | Bizim ≤ 30 dk oturum kaydımız için de yazılı doğrulama istenmeli. |
| AI / LLM kullanımı | Koşullarda ve gizlilik metninde hüküm yok. (`output=md` seçeneği "LLM'ler için" sunuluyor; bu bir özelliktir, izin değildir.) | AI değerlendirmesi için yazılı doğrulama istenmeli. |
| Free plan ve ticari kullanım | Free planın yalnız kişisel/ticari olmayan kullanım olduğuna dair hüküm yok; ticari izin de yazmıyor. | Belirsiz. |
| U.S. Legal Shield | Free, Starter ve Developer planlarda YOK; yalnız SerpApi'nin veri toplamasını kapsar, müşterinin kullanımını değil; yalnız ABD hukuku ve ABD mahkemesi. "Kullanım riski sizindir" ve müşteri tazmin yükümlülüğü (bölüm 14) var. | Hukuki risk bizde kalır. |
| Free plan limitleri | 250 arama/ay, saatte 50 garantili çıktı. Yalnız başarılı aramalar sayılır; önbellekten gelen, hatalı, başarısız aramalar sayılmaz. | |
| Kota dolunca | Sayfa, Free plan için otomatik yenileme/ücretlendirme davranışını SÖYLEMEZ. "Automatic Early Renewal" ayarı vardır. | Hesap panelinde bu ayarın ve ödeme yönteminin KAPALI/TANIMSIZ olduğu elle doğrulanmalı. |
| Saklama (gizlilik, bölüm 10) | Arama verisi 31 gün saklanır, sonra silinir. ZeroTrace (hiç saklamama) Free planda YOK. | Sorgu metni SerpApi'de 31 gün durur. |
| Konum / alt işleyiciler | SerpApi ABD'dedir; AWS, Cloudflare, Wasabi, Stripe, Postmark, Intercom ve çeşitli proxy sağlayıcıları. | KVKK m.9 yurt dışı aktarım. |
| DPA | `privacy@serpapi.com` adresinden talep üzerine. | İstenmeli. |
| KVKK | Adı geçmiyor; "applicable data protection laws" ve standart sözleşme maddeleri genel olarak anılıyor. | |

## 2. Hukukçunun yanıtlaması gerekenler

1. **Ticari kullanım ve gösterim:** SerpApi sonucunu (başlık, fiyat, mağaza adı) tüketici sitesinde göstermek koşullara uygun mu? Free planda mı, ücretli planda mı?
2. **Önbellek (≤ 30 dk, sohbete bağlı Redis kaydı) ve AI değerlendirmesi** (`CHAT_LIVE_ADVISOR`) koşullara uygun mu?
3. **Google ve mağaza hakları:** Sonuç Google Shopping'den geliyor; Google'ın şartları ve mağaza/marka hakları (başlık, fiyat, marka adı) açısından risk. Bu uygulama görsel göstermez (aşağıda 4).
4. **Yurt dışı aktarım (KVKK m.9):** Sorgu metni (kişisel veri süzgecinden geçmiş ürün terimi) ABD'deki SerpApi'ye gider. Aktarım dayanağı (açık rıza / standart sözleşme + Kurum bildirimi / yeterlilik) ve SerpApi ile DPA/standart sözleşme gerekip gerekmediği.
5. **Hukuki sebep:** Sorgunun işlenmesi sözleşmenin ifası mı yoksa meşru menfaat mi; `external_click` için meşru menfaat dengesi.
6. **Saklama süresi (`external_click`):** Aşağıda 3'teki öneri uygun mu?
7. **Aydınlatma metni:** `apps/web/app/live-shopping-disclosure.tsx` metni ve gizlilik politikası güncelleme tarihi.

## 3. `external_click` saklama süresi (ÖNERİ: 90 GÜN, uygulandı; hukukçu teyidi gerekir)

Mevcut durum: tablo yalnız ekleme (`arilla_app` DELETE edemez); hesap silinince `user_id` boşaltılır, satır kalır; **otomatik silme yok**.
Alanlar: kullanıcı kimliği, anonim oturum kimliği (`session_id`), sağlayıcı, opak referans, bağlantı türü, mağaza **ana makine adı**, listedeki fiyat, yüzey, zaman.
Adres, başlık, sorgu metni ve mağaza sayfası içeriği **yazılmaz**.

`click` tablosundaki 5 yıl (mali mevzuat, komisyon ve dönüşüm) bu kayıtlara UYGULANMAZ: `external_click` affiliate/komisyon kaydı değildir ve
mali kayıt zorunluluğu yoktur. Önerilen: **90 gün** (karar 0325; amaç: kötüye kullanım ve ölçüm; sohbet geçmişi, sorgu yorumu ve arama kalitesi özetiyle aynı süre; KVKK m.4 ölçülülük), sonra otomatik silme. Önceki 12 ay önerisi bırakıldı (gerekçe tablosu: karar 0325). Silme işi UYGULANDI (migration 0158, günlük `cleanup-auth`); hukukçunun yalnız süreyi ve gerekçeyi teyit etmesi beklenir.
Uygulama: migration 0158 (dar `SECURITY DEFINER` işlevi, 90 gün işlevde sabit), günlük temizlik adımı ve entegrasyon testi mevcuttur. Kamuya açık metin
saklama süresi sayısını yalnız bu iş uygulandıktan sonra söylemelidir; o zamana kadar metin yalnız mevcut davranışı anlatır (hesap silinince kimlik ilişkisi kalkar).

## 4. Yapılmayanlar (bilinçli)

- **Ürün görseli varsayılan olarak gösterilmez.** (Karar 0326: sunucu aktarımı hazır ama `CHAT_LIVE_IMAGES` KAPALI; görsel hakkı yanıtlanmadan açılmaz.) Aşağıdaki gerekçe geçerlidir: Sağlayıcının görsel adresleri üçüncü taraf Google alan adlarındandır; göstermek kullanıcı IP'sini Google'a aktarır
  (CLAUDE.md "üçüncü taraf CDN yok" kuralı) ve görsel hakkı sorusunu açar. Karar 0322 madde 9: ayrı izin bayrağı, Faz A'da yok. Yazılı onay ve ayrı karar olmadan eklenmez.
- **Otomatik SerpApi yönlendirmesi kapalı:** yalnız açık "internette de ara" talebi.
- **SearchApi.io etkin değil;** gelecekte eklenebilir sağlayıcı olarak mimaride (`ExternalProductProvider`) korunur.

## 5. SerpApi'ye gönderilecek yazılı izin talebi (taslak, İngilizce)

> Subject: Written confirmation of commercial use of SerpApi Google Shopping results (ManiCepte, Türkiye)
>
> Hello SerpApi team,
>
> We operate ManiCepte (manicepte.com), a Turkish consumer shopping assistant. When a signed-in user explicitly asks us to "search the internet",
> we send a short product query (filtered for personal data; no user identifiers or IP address) to the Google Shopping engine through SerpApi and show the user
> the returned product titles, listed prices and merchant names. We keep results only in a short-lived (≤ 30 minutes) server-side session record and never in a
> database. When the user clicks a merchant link we resolve it with the immersive product API. We may also pass the titles/prices to an LLM to produce a short
> comparison for that user.
>
> Could you confirm in writing: (1) that this commercial use and display to end users is permitted, including on the Free plan or which plan is required;
> (2) that the short-lived session storage and LLM-assisted summarization are permitted; (3) whether any attribution is required; (4) how exceeding the plan
> limit is handled (we need hard stop, no automatic charge); (5) that you can provide your DPA / Standard Contractual Clauses for transfers from Türkiye.
>
> Thank you.

## 6. Onay verilene kadar

Üretimde `LIVE_SHOPPING_LEGAL_APPROVED` açılmaz. Onay sonrası: `docs/prerelease-live-shopping.md` "Ekip pilotu: etkinleştirme planı".
