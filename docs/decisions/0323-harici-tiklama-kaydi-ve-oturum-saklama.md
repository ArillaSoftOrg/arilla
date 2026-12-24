# 0323 — Harici (canlı) ürünlerde tıklama kaydı ve kısa ömürlü oturum saklama (ÖNERİ)

**Durum:** TEKNİK YAKLAŞIM ONAYLANDI (ürün sahibi, 2026-12-19) ve YEREL olarak uygulandı. **Bu onay HUKUKİ onay DEĞİLDİR:**
harici ürün verisinin ticari gösterimi, SerpApi/Google sonuçlarının önbelleğe alınması ya da saklanması ve mağaza
bağlantılarının yönlendirilmesi için gereken sağlayıcı/mağaza/Google şartları hâlâ DOĞRULANMADI. Üretimde bayraklar
KAPALI kalır: `CHAT_LIVE_SEARCH`, `CHAT_LIVE_OUTBOUND`, `LIVE_SHOPPING_ENABLED`; üretimde ayrıca yazılı hukuki onay
olmadan `LIVE_SHOPPING_LEGAL_APPROVED` açılmaz. Teknik uygunluk (kayıt, TTL, temizlik, fail-closed) hukuki izin anlamına
gelmez ve bu iki karar birbirinden bağımsız tutulur.
**İlişkili:** 0322 (Faz C-2, "Karar bekleyenler" 1-2), 0102/0106 (internet ürün araması), CLAUDE.md kural 3, 8, 9, 10;
`docs/kvkk.md`; `.claude/rules/web-ui.md` ("Merchant'a giden her link `click` attribution kaydından geçer").
**Numara notu:** 0316 başka dalda alınmış, 0317-0319 paralel çalışmalar için boş bırakılmış; bu yüzden 0323.

## Sorun

SerpApi canlı aramasından gelen ürünlerin mağaza bağlantısı tıklama anında çözülüyor (`resolveLiveChatLink`). Bu bağlantıyı
vermek iki yerde mevcut kurallara çarpıyor:

1. **Kural 8** "Her dış çıkış `click` kaydı üretir; attribution kaydı olmadan merchant linki oluşturulmaz." 0102 istisnası
   YALNIZ Google Search grounding sonuçlarını kapsar (Google şartları gereği izlenemez, araya yönlendirme konamaz). SerpApi mağaza
   bağlantıları grounding sonucu DEĞİLDİR; bu istisna onları kapsamaz. `click.offer_id` `NOT NULL REFERENCES offer(id)` ve
   harici ürünün `offer` satırı yoktur. **Sahte `offer_id`/`offer` satırı üretilmeyecek**: kataloğu kirletir, kural 4/7'yi
   ve `price_point` bütünlüğünü bozar.
2. **Kural 3 / 0102 / 0322 madde 10** "harici sonuç kaydedilmez, önbelleğe alınmaz; kalıcı katalog oluşturulmaz." Aynı sohbette
   yeniden kullanım ve tıklama anı çözümleme (çözümleme tutamacı) için içerik bir yerde tutulmak zorunda.

## Karar önerisi A: harici çıkış için ayrı, katalogdan bağımsız kayıt (`external_click`)

**Öneri:** `click` tablosuna dokunma; harici çıkış için ayrı tablo ve ayrı çıkış yolu.

- Tablo (öneri; migration bu kararla birlikte, `packages/db`'de, geriye uyumlu: yeni tablo):
  `external_click(id uuid PK, user_id bigint NULL FK, session_id text NOT NULL, conversation_id uuid NULL, provider text NOT NULL,
  live_ref text NOT NULL, seller_host text NOT NULL, price_at_click bigint NULL (kuruş), surface text NOT NULL DEFAULT 'chat_live',
  created_at timestamptz NOT NULL DEFAULT now())`. `offer`/`product` FK'si YOK. Yalnız INSERT (kural 4 mantığı: değiştirilemez).
- Saklanmaz: tam URL, başlık, arama metni, çözümleme tutamacı, görsel (yalnız mağaza ana makine adı ve opak referans). Bu, KVKK
  ve "analitik yüküne kişisel veri koyma" kurallarıyla uyumlu ve saklama süresi `click` ile aynı (ayrı süre gerekmez).
- Çıkış yolu: arayüz doğrudan mağaza adresini DEĞİL, `/git/x/<jeton>` benzeri sunucu yolunu verir; yol önce `external_click`
  satırını yazar sonra yönlendirir. Böylece "kayıt olmadan link yok" kuralı korunur. Jeton kısa ömürlü, tek kullanımlık,
  kullanıcı ve sohbete bağlı (oturum deposunda).
- Kural 8 metni şu hale gelir: "Her dış çıkış bir tıklama kaydı üretir: katalog teklifi için `click`, harici (katalog dışı)
  teklif için `external_click`. Google Search grounding sonuçları 0102 istisnasındadır." Bu metin değişikliği KABUL
  edilmeden bayrak açılmaz.
- Komisyon/affiliate: harici teklifte affiliate yoktur; `external_click` gelir kaydı DEĞİLDİR. Sıralamada kullanılmaz
  ("komisyon belirleyici değil" kuralı etkilenmez). `conversion` ilişkisi yok.
- Rozet: harici kartlar zaten "İnternetten" etiketli; sponsorlu değil (kural 12 etkilenmez).
- Analitik: yeni olay önerilmez; gerekirse önce `docs/events.md` güncellenir (kural 13).

**Reddedilen alternatifler:**
- B) 0102 istisnasını SerpApi'ye genişletip kayıt tutmamak: kural 8'i zayıflatır, izlenebilirlik kaybolur; yalnız hukuk ve ürün
  sahibi açıkça isterse.
- C) Sahte/yer tutucu `offer` ve `offer_id` üretmek: kesinlikle HAYIR (katalog bütünlüğü, kural 4/7).
- D) `click.offer_id`'yi nullable yapmak: geniş etkili (attribution, creator raporları, conversion eşleşmesi) ve geriye uyumlu
  değil; harici çıkışı katalog analitiğine karıştırır.
- E) Bağlantı hiç vermemek (yalnız mağaza adı ve fiyat): güvenli ama kullanıcıya değer katmaz; geçici durum olarak ZATEN bu
  uygulanıyor (`CHAT_LIVE_OUTBOUND` kapalı).

## Karar önerisi B: kısa ömürlü oturum saklama (Redis), veritabanı DEĞİL

**Öneri:** harici sonuç içeriğini yalnız Redis'te, sohbete ve kullanıcıya bağlı, sert TTL'li oturum kaydı olarak tut.

- Ne tutulur: kart alanları (başlık, mağaza adları, listedeki fiyat), çözümleme tutamacı (yalnız sunucuda), çözümlenmiş mağaza
  teklifleri (tıklama sonrası). Görsel tutulmaz. Hiçbir şey `chat_message`e, `product`/`offer`/`price_point`e yazılmaz (şu an
  böyle: mesaj yalnız referans ve durum taşır).
- Ömür: varsayılan 30 dk, üst sınır 60 dk (`CHAT_LIVE_TTL_SECONDS`, uygulanmış). Süre dolunca kullanıcıya "süresi doldu" gösterilir;
  yeniden arama kullanıcı kararıdır ve yeni kredi harcar.
- Temizlik (EKLENMELİ, henüz yok): sohbet silinince ve hesap silinince anahtarlar silinir. Öneri: sohbet başına anahtar dizini
  (`chatlive:<sohbet>:index` kümesi) ya da kullanıcı kümesi; silme akışları (`deleteAccount`, sohbet silme) bunu çağırır.
  Bu yapılmadan 60 dk TTL tek temizliktir (en kötü durum: silinen sohbetin kartları ≤ 60 dk Redis'te kalır).
- Erişim: anahtar `chatlive:<sohbetUuid>:<ref>:p`; sohbet sahipliği çağıranda doğrulanır; başka sohbetin referansı bulunamaz
  (testle kilitli).
- Hukuki: Google/SerpApi şartlarının "oturum önbelleği / sonuçların kısa süre saklanması"na izin verip vermediği DOĞRULANMADI.
  Doğrulanmadan üretimde açılmaz (`LIVE_SHOPPING_LEGAL_APPROVED`). Bu öneri o izni VARSAYMAZ.
- CLAUDE.md kural 3 istisna metnine eklenecek: "Harici (canlı) arama sonuçları veritabanına yazılmaz; yalnız ≤ 60 dk oturum
  kaydı olarak sohbete bağlı tutulur ve sohbet/hesap silinince silinir (karar 0323)."

**Reddedilen alternatifler:**
- Sonucu `chat_message.payload`/snapshot'a yazmak: kalıcı katalog dışı içerik; kural 3 ve 0102'ye doğrudan aykırı.
- Tarayıcıda (istemcide) saklamak: tutamaç tarayıcıya gider (0322 madde 8), `localStorage` zorunlu akış kuralına da aykırı.
- Hiç saklamamak: her gösterimde yeni arama (kredi), tıklamada çözümleme imkânsız.

## Kabul koşulları (öneri kabul edilirse)
1. CLAUDE.md kural 3 ve 8 metinleri güncellenir (önce metin, sonra kod; çalışma şekli kuralı).
2. Migration (`external_click`) `docs/schema.sql` ile başlar; geriye uyumlu; yalnız INSERT yetkisi.
3. Çıkış yolu, jeton, birim ve entegrasyon testleri; "kayıt yazılamazsa bağlantı verilmez" (fail-closed).
4. Silme akışlarında oturum kaydı temizliği ve testi.
5. Hukuki onay (ticari kullanım ve oturum önbelleği) yazılı olarak verilmeden `LIVE_SHOPPING_LEGAL_APPROVED` açılmaz.
6. Gerçek sohbet E2E (CLAUDE.md "AI sohbet kabul testi") ve gerçek sağlayıcı E2E ayrı, onaylı kota ile yapılır.

## Sonraki zorunlu geliştirme (kapsam dışı, ertelenmedi)
Harici ürünlerin **AI karşılaştırma ve danışmanlık** sisteminde kullanılması zorunlu bir sonraki geliştirmedir. Veri sözleşmesi
hazır (`LiveProductEvidence`, `LIVE_CHAT_CAPABILITIES`); tüketici yok ve arayüz bu işlevleri sunmuyor. Bu karar o işi
engellemez; yalnız harici ürün kimliğinin (`lr_…`) sayısal katalog kimliğinden ayrı kalmasını şart koşar.

## Uygulama (2026-12-19; yerel, izole veritabanında doğrulandı; üretime YAZILMADI)

Seçilen yaklaşım A (ayrı `external_click`) ve B (≤ 30 dk Redis oturum kaydı), şu ayrıntılarla:

- **Şema:** `migrations/0149_external_click.sql` + `docs/schema.sql` + `packages/db/src/schema/attribution.ts`. `click`, `offer`,
  `product`, `price_point` DEĞİŞMEDİ; sahte `offer_id` yok. Kolonlar: `id, user_id, session_id, provider, live_ref, link_kind
  (listed_store|alternative_store), seller_host, price_at_click (kuruş), surface, created_at`. Tam URL, başlık, arama metni,
  sağlayıcı belirteci, API anahtarı, ham ürün verisi, sohbet kimliği YOK (CHECK kısıtları tam URL'yi reddeder; testle kilitli).
  `arilla_app`: SELECT/INSERT; UPDATE YALNIZ `user_id` (hesap silince kimliksizleştirme); DELETE/TRUNCATE yok.
- **Çıkış yolu:** sohbet mağaza adresini vermez; `/git/x/<sohbet>/<jeton>` (`apps/web/app/git/x/.../route.ts`). Jeton 18 bayt
  rastgele, tek kullanımlık (`GETDEL`), kullanıcıya bağlı, ömrü ≤ 10 dk ve ürün kaydının kalan ömründen uzun değil. Yol: oturum
  ve ürün erişimi -> bot/HEAD/önyükleme ise 204 (jeton tüketilmez) -> jetonu tüket -> adresi YENİDEN doğrula (`toSafePublicUrl` +
  `looksLikeProductPage`: yalnız https, standart port, kimlik bilgisi/IP/özel ağ/Google/arama-liste-kök sayfası yok) ->
  `external_click` yaz -> 302. Kayıt yazılamazsa 503 ve yönlendirme YOK (fail-closed). Jeton yalnız doğrulanmış adres için
  üretilir; doğrulanamayan teklif bağlantısız kalır.
- **Kredi:** çözümleme ürün başına bir kez; sonuç aynı oturum kaydında kalır. Aynı ürünün tekrar tıklanması, başka satıcı
  teklifi ve yeni çıkış jetonu üretimi sağlayıcıya GİTMEZ (testle: sağlayıcıya 1 `immersive` çağrısı, `api_usage` 1 resolve).
- **TTL:** MUTLAK üst sınır 30 dk. Ürün kaydı oluşturulurken `exp` yazılır; çözümleme yazımı kalan ömürle yapılır, süreyi
  UZATMAZ. `CHAT_LIVE_TTL_SECONDS` 30 dk üstüne çıkamaz. Süre dolunca kayıt "süresi doldu" olur.
- **Temizlik:** `store.purge(sohbet)` ürün kaydı, çözümleme ve jetonları siler (anahtar deseni UUID doğrulanmadan kullanılmaz).
  Hesap silmede (`deleteAccount`) sohbet kimlikleri silmeden ÖNCE okunur ve işlem sonrası temizlenir; `external_click.user_id`
  NULL'lanır, satır kalır. Saklama temizliği (`purgeExpiredConversations`, 90 gün) silinen sohbetleri de temizler. Kullanıcı
  tarafında "sohbeti sil" işlevi henüz yok; olduğunda aynı `purgeLiveSessions` çağrılmalıdır. Temizlik en iyi çabadır: Redis
  erişilemezse silme akışı bozulmaz, kalan kayıtlar ≤ 30 dk içinde TTL ile kendiliğinden gider.
- **CLAUDE.md:** kural 3 ve 8 metinleri bu karara göre güncellendi (önce metin).

## Hâlâ açık (bu kararın kapsamı dışı)
- Hukuki onay (yukarıda); `LIVE_SHOPPING_LEGAL_APPROVED`.
- AI karşılaştırma ve danışmanlıkta harici ürün kullanımı (zorunlu sonraki geliştirme).
- `docs/kvkk.md` ve gizlilik metninde `external_click` ve ≤ 30 dk geçici veri açıklaması (metin işi; yayınlanmadı).
- Gerçek sohbet E2E (CLAUDE.md "AI sohbet kabul testi") ve gerçek sağlayıcı E2E (onaylı kota).
