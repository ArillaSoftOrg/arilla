# 0307 — Danışman: tür etiketli, doğrulanabilir iddia sözleşmesi

Durum: kabul (0302'yi genişletir; model çağrı sayısı ve bayrak kapısı değişmez)

## Sorun

0302'de model, ürün başına tek bir serbest `reason` cümlesi yazıyordu ve doğrulayıcı cümleyi bütün olarak
kabul ya da reddediyordu. Canlıda ve kayıtlı çıktılarda iki kusur görüldü:

- Cümlede tek bir kanıtsız parça ("uygun fiyatıyla", "güncel donanımıyla") varsa doğru ürün seçimi
  de açıklamasıyla birlikte düşüyordu ya da açıklama başlık/fiyat tekrarına iniyordu.
- Kanıta dayalı ama kesin olmayan, kullanıcı ihtiyacına bağlı çıkarımlar ("oyun için daha üst sınıf
  görünüyor") yazılamıyordu; sözleşmede böyle bir tür yoktu.

## Karar

1. **Her ürün için karar ve iddialar ayrılır.** Seçim (`item`, `evidence` alıntıları) doğrulanmış karardır.
   Açıklama, türü olan iddialardan (`claims`) kurulur. Geçersiz tek iddia yalnız kendisini düşürür; seçim ve
   diğer geçerli iddialar kalır. Hiçbir iddia geçmezse ve karar kanıtı doğrulanıyorsa olgu o alıntıdan
   sunucuda kurulur (`assembledFact`); doğrulanabilir hiçbir şey yoksa ürün seçilmez.
2. **Yedi tür** (`advisor/claims-contract.ts`), her biri kendi kuralıyla doğrulanır:
   - `fact` ürüne özgü doğrulanmış olgu: alıntı kanıt metninde birebir, rakam ve risk sözcüğü alıntıda;
   - `seller` satıcı iddiası ("orijinal", "garantili", "%100"): doğrulanmış gerçek gibi sunulmaz, alıntı
     "Satıcı ifadesi" etiketiyle gösterilir; bir `fact` içinde satıcı sözcüğü geçerse tür otomatik `seller` olur;
   - `computed` hesaplanan olgu (`price_gap`, `price_rank`, `budget_fit`): metni SUNUCU yazar, model rakam yazmaz;
     bütçe arama niyetinden (`priceMin/priceMax`) gelir, metinden ayrıştırılmaz;
   - `general` genel teknik bilgi: ürüne özgü değerlendirme değildir; bir ürün alıntısına dayanak bağlıdır;
     performans/kalite sınıfı sözcük ve rakam içeremez;
   - `inference` kanıta dayalı koşullu çıkarım: dayandığı ürün alıntısı VE kullanıcı gereksinimi (sorgudan
     alıntı) doğrulanır, çekinceli yazılmak zorundadır; sert risk sınıfları (FPS, pil süresi, kalıcılık,
     dayanıklılık, soğutma, malzeme, uyumluluk, garanti, stok, teslimat, küme geneli üstünlük) yalnız ürün
     kanıtının kendisinde geçiyorsa serbesttir; yumuşak sınıflar (performans, kalite, sessizlik, ağırlık)
     yalnız kullanıcının KENDİ gereksiniminde geçiyorsa;
   - `advice` kullanıcı durumuna özgü tavsiye: gereksinim sorgudan alıntılanır, rakam yalnız sorgudaki rakamlar;
   - `unknown` belirsizlik: kanıtta olmayan bilgi, bir yokluk ifadesi içermelidir.
3. **Satın alma tavsiyesi** (`advice` alanı) ürünlere `p1/p2` kimliğiyle değinebilir (sunucu ürün adıyla
   değiştirir); rakam yalnız sorgudaki rakamlar, risk sözcüğü yalnız sorgudakiler.
4. **Kullanıcıya görünen gerekçe** `composeReason` ile iddialardan kurulur; sabit şablon, zorunlu paragraf ya da
   kelime sayısı yoktur. İddia sayısı üst sınırı kanıt düzeyine göre şemada daralır (title_only 3, partial 4,
   rich 5). Kayıtlı görünüm `claims` alanını taşır (eski kayıtlarda yok; `reason` geçerlidir).
5. **Aynı model çağrısı.** Çağrı sayısı, tavanlar, `api_usage`, zaman aşımı, bayrak (`CHAT_ADVISOR` +
   `CHAT_ADVISOR_USERS`) değişmez. Yeni sözleşme varsayılandır; `CHAT_ADVISOR_CLAIMS=off` eski serbest gerekçe
   sözleşmesine döner (kod yolu korunur). Eski çıktı biçimi doğrulayıcıdan hâlâ geçer.
6. `validateAnswer` (cevap yolu) ve 0302'nin kapsam kuralları (küme geneli üstünlük, gösterilen liste
   istatistiği, etiket hesabı) gevşetilmedi.

## Deneysel `advisor/*` (arilla-planner) ile ilişki

Ayrı bir danışman motoru kurulmadı. Evidence-first fikri (karar ve açıklama ayrımı, sunucu hesaplı fark,
satıcı iddiası etiketi, doğrulanmış karar kanıtından yedek açıklama) canlı `EvidenceContext` üzerine taşındı.
Deneysel `fit-guard` ve bütçe ayrıştırıcısı KOPYALANMADI: ürün uygunluğu Qualification Engine'in, bütçe de
IntentV2 niyetinin işidir; danışman bütçeyi niyetten okur.

## Reddedilen alternatifler

- Cümle parçalarına bölüp kurtarma: ürün kanıtından sapan ("uygun fiyatlı bir seçenektir") parçaları geçirir.
- Serbest metin + daha gevşek doğrulayıcı: kanıtsız iddia sızdırır.
- Kesin performans çıkarımına izin veren tür: kanıtsız FPS/pil/dayanıklılık iddiasıdır.

## Sınırlar

- `general` türünün DOĞRULUĞU (genel teknik bilginin gerçekliği) sunucuda doğrulanamaz; tür etiketi ("Genel bilgi")
  ve ürüne özgü olmama kuralıyla sınırlanır, kalite ölçümünde ayrıca denetlenir.
- Çekince sözcüğü zorunluluğu sözcüksel bir korumadır; anlamsal olarak kesin hüküm taşıyan çekinceli bir cümle
  ancak insan/AI denetiminde yakalanır.
- Kanıt zenginliği hâlâ üretimde sınırlıdır (0302): title_only kanıtta çıkarım derinliği sınırlıdır.
