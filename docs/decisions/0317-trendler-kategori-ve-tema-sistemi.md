# 0317 - Trendler: yönetilebilir kategori ve tema sistemi (`trend_term`)

**Durum:** Kabul edildi. Aşama 1 (bu karar): ADR + eklemeli veritabanı şeması + Drizzle + yetkiler.
Seed/geri doldurma, core servisleri, yönetim arayüzü ve `/trendler` geçişi sonraki aşamalardır.
**İlişkili:** 0316 (editoryal düzen; bu karar bazı maddelerini değiştirir, aşağıda), 0077/0147/0149
(trend koleksiyonları ve yönetimi), 0158 (sitemap/JSON-LD), 0263 (ana sayfa Trendler).

## Bağlam

0316 konu sistemini kodda sabit bir listeyle (`trend-taxonomy.ts`) ve `trend.category` CHECK'i
(`moda`, `guzellik`, `ev-yasam`, `ogrenci`, `genel`) üzerinden geçici bir adaptörle çözdü. Yeni ürün
kararları: Trendler yönetilebilir bir editoryal keşif alanıdır; kategori, tema ve (ileride) hedef kitle
ayrı kavramlardır; kategori/tema sayısı sabit olmaz; bir koleksiyonun isteğe bağlı tek ana, birden çok
ikincil kategorisi ve birden çok teması olur; Öne Çıkanlar bağımsız kalır.

## Karar

1. **Tek terim tablosu + tek ilişki tablosu (C modeli).**
   - `trend_term(kind, slug, label, sort_order, is_visible)`; `kind` yalnız `category` ve `theme`.
     `audience` yoktur; gerektiğinde CHECK'e bir değer eklemek yeter.
   - `trend_term_link(trend_id, term_id, kind, role, position, source)`; rol: kategori için `primary` ya da
     `secondary`, tema için `member`. Bir koleksiyonun **en çok bir** ana kategorisi vardır (kısmi UNIQUE
     indeks); ana kategori isteğe bağlıdır.
   - `trend_term_ownership(trend_id)`: bir editörün koleksiyonun sınıflandırmasını devraldığının kalıcı
     kaydı (aşağıda geçiş sözleşmesi).
   - `trend_classification` görünümü: kategori durumu `primary` / `secondary_only` / `uncategorized`.
     "Ana kategorisi yok ama ikincili var" ile "tamamen kategorisiz" ayrı durumlardır.
2. **Başlangıç kategorileri (12, bu sırayla; seed sonraki aşamada):** Moda & Aksesuar, Teknoloji &
   Elektronik, Ev & Yaşam, Güzellik & Kişisel Bakım, Spor & Outdoor, Hobi & Eğlence, Kitap & Kırtasiye,
   "Anne, Bebek & Çocuk", Otomobil & Motosiklet, Evcil Hayvan, Yapı Market & Bahçe, Süpermarket & Gıda.
   Başlangıç temaları: Sezonluk (`sezonluk`) ve Öğrencilere Özel (`ogrenci`). Kategori sayısına kod sınırı yoktur.
3. **Öne Çıkanlar bağımsızdır:** `trend.featured`; terim değildir, sekme olarak her zaman ilk sıradadır.
4. **Sezonluk** artık dinamik bir temadır. `trend_type` mevsimlik/kampanya seçilince form Sezonluk temasını
   *düzenlenebilir varsayılan öneri* olarak seçili getirir; otomatik kural yoktur. Yayın pencereleri
   (`active_from/until`, `trend_type`) koleksiyonda kalır; **tema bazlı ayrı yayın penceresi yoktur**.
5. **Öğrenci** ürün kategorisi değil, temadır.
6. **Sıralama/görünürlük:** `sort_order` (eşitlikte `id`) ve `is_visible`. Gizli terim sekme/şerit olmaz;
   koleksiyonları "Tüm koleksiyonlar"da kalır. Boş kategori ve boş tema (görünür koleksiyonu yok) hiç
   çizilmez (0316 §4 aynen; görünürlük kuralı 0077 §5).
7. **Silme yok:** terim silinmez, gizlenir. Bağlı terim FK ile (`RESTRICT`) korunur; uygulama rolünün
   `trend_term` üzerinde DELETE yetkisi yoktur. `slug` ve `kind` oluşturulduktan sonra değişmez (uygulama
   rolü yalnız `label`, `sort_order`, `is_visible`, `updated_at` kolonlarını güncelleyebilir).
8. **Slug ve HTML kimlik çakışmaları (DB kısıtı).** Sayfadaki kimlikler: panel `trend-<slug>`, sekme
   `trend-sekme-<slug>`, tema bölümü `trend-tema-<slug>`, tema başlığı `trend-tema-<slug>-baslik`,
   `trend-all`. Bu yüzden: `slug` tüm terimlerde tekildir (kategori ile tema aynı slug'ı alamaz);
   `featured`, `all`, `now`, `seasonal`, `moda`, `guzellik`, `genel` ayrılmıştır (eski çapalar); kategori
   slug'ı `ogrenci`, `tema-*` ya da `sekme-*` olamaz; tema slug'ı `*-baslik` ile bitemez. (`ogrenci`
   yalnız tema slug'ıdır: `#trend-tema-ogrenci` bugünkü canlı kimliktir.)
9. **Üyelik tam, gösterim tekilleştirilmiş:** bir koleksiyon ana + ikincil kategorilerinin hepsinde ve tüm
   temalarında *üyedir*. Aynı anda görünen yüzeylerde tekrar azaltma yalnız sunum kuralıdır (0316
   Revizyon 1: ilk açık sekmede görünen tema şeridinde tekrarlanmaz; bir koleksiyon en çok bir tema
   şeridinde görünür, tema `sort_order`'ı önceliklidir; "Tüm koleksiyonlar" eksiksizdir). Sekme içinde ana
   kategorisi o olanlar önce, ikincil olanlar sonra gelir. İkincil kategori sayısı için zorunlu sınır yok;
   yönetim aşamasında uyarı değerlendirilir.

## 0316'dan değişenler

| 0316 | Bu karar |
|---|---|
| §1 hedef yapı: 9 konu | **12 kategori**; adlar değişti (Teknoloji → Teknoloji & Elektronik, Güzellik & Bakım → Güzellik & Kişisel Bakım, Otomobil & Aksesuar → Otomobil & Motosiklet); Kitap & Kırtasiye, Yapı Market & Bahçe, Süpermarket & Gıda eklendi. Sabit liste kod değil veridir. |
| §2 temalar: Sezonluk = `trend_type`, Öğrenci için alan "ayrı aşama" | Sezonluk ve Öğrenci veri tabanlı, yönetilebilir temalardır; çoklu üyelik. `trend_type` otomatik tema değil, form önerisi. |
| §3 genel koleksiyonlara zorunlu konu yok | Aynen; ayrıca ana kategorisiz + ikincil kategorili durum desteklenir ve `trend_classification` ile ayrılır. |
| §4 boş konu gösterilmez | Aynen; boş tema da gösterilmez. |
| §5 kategoriye özel URL yok | Aynen (sekmeler sayfa içi). `slug` değişmez ve çapa alanı yukarıda kilitli olduğundan ileride URL eklemek kırıcı olmaz. |
| §8 geçiş adaptörü (`trend-taxonomy.ts`) | Aşamalı kalkar: önce veriden okunur, adaptör yalnız geri doldurma eşlemesi olarak kalır. |
| Revizyon 1 "bir koleksiyon en çok bir temada" | Üyelik çoklu, **şerit gösterimi** tekil (madde 9). |
| §6, §7 (fiyatsız kart, kapak) | Değişmez; kapsam dışı. |

## Geçiş sözleşmesi (eski yönetim yazmaları ↔ yeni ilişkiler)

Kaynak gerçek zamanla el değiştirir; sıra ihlal edilmez:

- **F0 (bu aşama):** şema eklenir, tablolar boştur, hiçbir kod okumaz. `trend.category` tek gerçektir.
- **F1 (seed + geri doldurma + eski-yazma senkronizasyonu; migration 0150, 0151):** 12 kategori ve 2
  tema tohumlanır (`ON CONFLICT (slug) DO NOTHING`: yeniden çalıştırma etiket, sıra ve gizleme
  düzenlemelerini ezmez). Geri doldurma yalnız **sahiplenilmemiş** koleksiyonlara yazar ve belirsiz atama
  yapmaz: `moda`/`guzellik`/`ev-yasam` → ana kategori; `ogrenci` → yalnız Öğrencilere Özel teması (ana
  kategori yok); `genel` → ilişki yok; `trend_type <> 'evergreen'` → Sezonluk teması. İkincil kategori ve
  diğer 9 kategori hiçbir koleksiyona atanmaz. Okuma hâlâ `trend.category`'dendir. Eski yönetim ekranı
  F1–F2 boyunca yalnız `trend.category`/`trend_type` yazar; `trend` üzerindeki AFTER ROW tetikleyicisi bu
  yazmayı **aynı işlemde** ilişkilere yansıtır (işlem geri alınırsa ilişkiler de gider; hata eski
  yazmayı da düşürür, sessiz sapma olmaz). Yalnız `source IN ('migration','legacy_sync')` satırları
  yönetilir; `editor` satırlarına ve sahiplenilmiş koleksiyonlara dokunulmaz. Eşleme tek yerdedir
  (`trend_term_legacy_desired`).
- **F2 (core yazma yolu):** yeni yönetim yazması ilişkileri **ve** türetilmiş `trend.category`'yi tek
  işlemde yazar (çift yazım) ve koleksiyonu sahiplenir (`trend_term_ownership`). Türetme kuralı: eski
  uygulamanın temsil edebildiği ana kategori (`moda`, `guzellik`, `ev-yasam`) varsa o; yoksa Öğrenci teması
  varsa `ogrenci`; yoksa `genel`.
- **F3 (okuma geçişi):** `/trendler` yeni ilişkilere **yalnız** şu koşullarla geçer: çift yazım canlı,
  eşdeğerlik denetimi temiz (sahiplenilmemiş koleksiyonlarda eski eşlemeden türeyen ile ilişkiden türeyen
  aynı; sahiplenilenlerde ilişkiden türetilen kategori saklı değerle aynı) ve mevcut sayfa çıktısı
  (sekmeler, şeritler, sayılar, sıra) bugünküyle birebir.
- **Sahiplik ve silinen ilişkiler:** uygulama rolünün `trend_term_link` üzerindeki her yazma ya da silmesi,
  koleksiyonu aynı işlemde (tetikleyici) kalıcı olarak sahiplenir; sahiplik kaydı silinemez/güncellenemez.
  Geri doldurma ve eski-yazma senkronizasyonu sahiplenilmiş koleksiyona dokunmaz: editörün sildiği ya da
  değiştirdiği ilişki geri gelmez, yeniden çalıştırma güvenlidir.
- **Geri alma (rollback):** tamamen eklemelidir; yeni tablolar ve veri hiçbir geri almada silinmez ve eski
  kod onlara bakmaz. Eski uygulamanın temsil sınırları: yalnız 5 `category` değeri; ana kategorisi
  `moda`/`guzellik`/`ev-yasam` olmayan yeni kategoriler `genel` görünür; ikincil kategoriler, birden çok
  tema, terim sırası/görünürlüğü ve Öğrenci ile ana kategori birlikteyken ana kategori görünmez. Eski
  uygulama bir sahiplenilmiş koleksiyonun `trend.category` değerini değiştirirse bu ilişkilere **yansımaz**;
  yeniden ileri alınınca eşdeğerlik denetimi farkı listeler, otomatik üzerine yazma yoktur (editör çözer).
- **Daraltma (contract):** `trend.category` ve CHECK'i ancak F3 bir sürüm sağlıklı çalıştıktan sonra, ayrı
  bir PR'da kaldırılır (kural 14).

## SECURITY DEFINER istisnası (0150; ADR 0021 kalıbı)

Senkronizasyon tetikleyicisi (`trend_term_sync_trigger`) `SECURITY DEFINER`'dır ve sahibi migration'ı
çalıştıran roldür. Neden: eski admin yazması `arilla_app` ile gelir; aynı rolün `trend_term_link`
yazması koleksiyonu **sahiplenir** (0149 tetikleyicisi `current_user = 'arilla_app'` ister). Otomatik
senkronizasyonun yanlışlıkla sahiplenme üretmemesi için tetikleyici sahip rolle koşar. Sertleştirme:
`search_path` sabit, üç fonksiyonun EXECUTE'u PUBLIC'ten alınır (arilla_app doğrudan çağıramaz), gövde
sabit SQL. Bedel (0021 ile aynı): `arilla_app` yetkileri daraltılsa bile bu yol sessizce çalışır. Kontrol
listesi: `pnpm db:verify` (doğrudan çağrının 42501 verdiği ve ilişki yazmalarının sahiplenme
üretmediği); `SELECT proname, prosecdef, proowner::regrole, proconfig FROM pg_proc WHERE proname LIKE
'trend_term_sync%'` (`prosecdef = t`, `proconfig` içinde `search_path`); sahip değişirse yeni sahibin
`trend_term_link` ve `trend_term_ownership` üzerinde yetkisi doğrulanır.

## Eşzamanlılık sözleşmesi

Senkronizasyon, yazılan `trend` satırının kilidi altında çalışır. **Yeni yazma yolu (F2) ilişkilere
dokunmadan önce `trend` satırını `FOR UPDATE` ile kilitlemek zorundadır** (mevcut `lockTrendForEdit`
kalıbı): böylece editör devri ile eski-yazma senkronizasyonu sıralanır; editör silmesinin üzerine
senkronizasyon geri ekleme yapamaz. Sahip rolle (psql/betik) elle ilişki değişikliği sahiplenme ÜRETMEZ;
elle yapılıyorsa aynı işlemde `trend_term_ownership` satırı da eklenir, aksi halde geri doldurma
yeniden çalıştığında değişikliği geri alır.

## Açık nokta (F3): tema sırası ve tekilleştirme önceliği

Bugünkü sayfa, Sezonluk şeridini Öğrenci şeridinden **önce** çizer ama tekilleştirmede daha özel tema
(Öğrenci) önce seçer. Tek `sort_order` ikisini birden karşılayamaz: tohum, mevcut çizim sırasını korumak
için Sezonluk=10, Öğrencilere Özel=20'dir. F3'te "bir koleksiyon en çok bir şeritte" önceliği açıkça
belirlenmeli (ör. çizim sırasının tersi ya da ayrı öncelik alanı); aksi halde sayfa çıktısı değişir.

## Yetkiler ve yetki sınırları (uygulama rolü `arilla_app`)

- `trend_term`: SELECT, INSERT; UPDATE yalnız `label`, `sort_order`, `is_visible`, `updated_at`;
  DELETE yok.
- `trend_term_link`: SELECT, INSERT, DELETE; UPDATE yalnız `role`, `position`, `source`.
  (`trend_id`, `term_id`, `kind` değişmez: taşıma silip eklemedir.)
- `trend_term_ownership`: SELECT, INSERT; UPDATE/DELETE yok (kalıcı kayıt).
- Mevcut `trends.manage` yeteneği yeter; yeni yetenek ve yeni denetim altyapısı yok (denetim olayları
  sonraki aşamada `recordAdminEvent` ile).

## Reddedilen alternatifler

- `trend.topic_id` + tema dizisi: ikincil kategori ve çoklu tema bütünlüğü sağlamaz.
- Kategori/tema/hedef kitle için üç tablo: üç CRUD ve üç yönetim ekranı; hedef kitlenin bugün yüzeyi yok.
- JSONB etiketler: referans bütünlüğü, sıra ve görünürlük yok.
- Ürün `category` ağacını yeniden kullanmak: farklı kavram (ürün sınıflandırması, `is_discoverable`);
  editoryal değişiklik ürün taksonomisini bozar.
- Geri doldurmayı yalnız migration'ın bir kez çalışmasına bırakmak: yeniden çalıştırma ve geri yükleme
  editör değişikliklerini ezer; DB düzeyinde sahiplik kaydı seçildi.

## Kapsam dışı (şimdi)

Alt kategori, kategoriye özel URL, kategori bazlı öne çıkarma, otomatik koleksiyon, AI uygunluk
kontrolü, tema bazlı yayın penceresi, kapak/koleksiyon detay tasarımı, Keşfet ve kişiselleştirme.
Süpermarket & Gıda için ek içerik koruması bu karara dahil değildir; mevcut kurallarla değerlendirilir.

## F2: core servisleri, çift yazım, sahiplenme ve eşdeğerlik denetimi (uygulandı)

Dosyalar: `packages/core/src/admin/trend-terms.ts` (yazma servisleri), `trends/trend-term-projection.ts`
(saf türetme/doğrulama), `trends/trend-term-equivalence.ts` (salt okunur denetim). Arayüz, yönetim ekranları,
curate ve okuma yolu DEĞİŞMEDİ; yeni servisleri henüz hiçbir ekran çağırmıyor.

**Servisler (hepsi `trends.manage`, gerekçe zorunlu, denetim satırı aynı işlemde):** `listTrendTerms`,
`createTrendTerm`, `renameTrendTerm`, `setTrendTermVisibility`, `reorderTrendTerms`,
`getTrendClassification`, `setTrendClassification`; `createTrend` isteğe bağlı `classification` alır.
Yeni denetim eylemleri: `trends.classify`, `trend_terms.create|update|visibility|reorder`; hedef türü `trend_term`.

**Kurallar**
- Sınıflandırma yazımı önce `trend` satırını `FOR UPDATE` ile kilitler; `expected` (ana, ikincil, tema) tutmazsa
  `conflict`. Ana kategori isteğe bağlı; ikincil sayısında sınır yok; tema çoklu. Sıra `sort_order`.
- **Sahiplenme açıkça yazılır** (`trend_term_ownership`, ilişkilerden ÖNCE): bilinçli boş liste de koleksiyonu
  editörün yapar (ilişki değişmese bile); `unchanged` yalnız zaten sahipli ve aynı şekilde döner. Sahiplik
  tetikleyicinin rol adına bağımlı değildir.
- Eski `trend.category` her yazımda ilişkilerden **deterministik** türetilir: ana kategori
  moda-aksesuar/guzellik-kisisel-bakim/ev-yasam ise eski karşılığı; değilse Öğrencilere Özel üyeliği varsa
  `ogrenci`; değilse `genel`. `trend_type` ilişkilerden TÜRETİLMEZ (ayrı alan, mevcut düzenleme akışı).
- Gizli terim yeni atanamaz; mevcut atama korunur. Terim silinmez. Sıra: türdeki TÜM terimlerin tam listesi,
  tek `UPDATE`, 10'ar aralık; oluşturma ve sıralama tür başına advisory kilitle sıralanır.
- `createTrend`: `classification` verilirse `details.category` YOK SAYILIR ve türetilen değer yazılır; verilmezse
  eski yol (yalnız `category`, ilişkileri 0150 yansıtır). Geçersiz terim `TrendValidationError` ile atılır ve
  işlem (satır, ilişkiler, sahiplik, denetim) tümüyle geri alınır.
- Eski `updateTrendDetails` `category` değiştirirse sahipli koleksiyonda ilişkilere YAZILMAZ (sahiplik kuralı).

**Temsil kaybı (eski model tek değerli, beş değerlidir; hata değil, belgelenmiş kayıp):**
1. Ana kategori + Öğrencilere Özel teması birlikte → eski kolon yalnız ana kategoriyi taşır; Öğrenci üyeliği eski
   uygulamada görünmez.
2. Eski beş değer dışı ana kategori (ör. Teknoloji) → eski kolon `genel` (Öğrenci teması varsa `ogrenci`).
3. İkincil kategoriler, Sezonluk/Öğrenci dışı temalar, terim sırası ve gizliliği → eski modelde yok.
4. Sahipli koleksiyonda Sezonluk üyeliği `trend_type`tan bağımsız değişebilir (`trend_type` eski yerde kalır).

**Eşdeğerlik denetimi** (`auditTrendClassificationEquivalence`, salt okunur) üç ayrı kova döner:
`unowned` (sahiplenilmemiş; ilişkiler eski değerlerden türetilenle aynı olmalı, değilse GERÇEK sapma),
`owned.drift` (`trend.category` ilişkilerden türetilenle aynı değil: GERÇEK sapma, ör. devirden sonra eski ekran
yazdı), `owned.expectedLosses` (yukarıdaki kayıp kodları; sapma sayılmaz). `clean` = gerçek sapma yok.
**F3 kapısı:** yalnız `clean` iken ve sayfa çıktısı birebir aynıysa.

### F3 önerisi: tema bölüm sırası ve tekilleştirme önceliği

Bugünkü çizim: Sezonluk şeridi Öğrenci şeridinden ÖNCE; tekilleştirmede ise Öğrenci (daha özel) önce seçilir.
Tek `sort_order` iki işi birden yapamaz. Öneri: **iki ayrı kavram.** (a) Bölüm çizim sırası = `trend_term.sort_order`
(editör düzenler, mevcut: Sezonluk 10, Öğrenci 20). (b) Tekilleştirme önceliği = bir koleksiyon birden çok
temadaysa şeritte yalnız tek yerde görünür; öncelik **sabit kod kuralı**dır: önce `ogrenci`, sonra diğer temalar
`sort_order`'a göre (bugünkü davranışın birebir korunması). Yeni şema alanı gerekmez; editör önceliği ancak
gerçek bir ihtiyaç doğarsa `trend_term.dedupe_rank` (eklemeli) ile gelir. Üyelik her zaman tamdır; yalnız
GÖSTERİM tekilleşir. F3 testi: aynı veriyle eski ve yeni okuma çıktısı birebir (eşdeğerlik denetimi + sayfa
modeli karşılaştırması).

### Test fixture notu (boş katalog)
`trend-collections.integration` taze DB'de kırılıyordu; sebep boş katalog değil, testin ürünü KİMLİK numarasıyla
aramasıydı (taze DB'de kimlik tek hane; arama ≥2 karakter ister). Test, teste özel başlık etiketiyle aramaya
çevrildi; artık katalogdan bağımsız. Yeni F2 testleri kendi geçici DB'sini kurar ve katalog gerektirmez.

## Yönetim paneli entegrasyonu (uygulandı) ve `dedupe_rank` değerlendirmesi

**Yönetim:** `/yonetim/trendler` (ana/ikincil/tema sütunu; filtreler: ana kategorili, yalnız ikincil, kategorisiz;
editör/migration kaynağı), `/yonetim/trendler/terimler` (oluşturma, etiket, gizleme, sıra, kullanım sayısı),
`/yonetim/trendler/denetim` (eşdeğerlik denetimi, salt okunur). Koleksiyon formundaki eski kategori seçicisi
kaldırıldı; kayıt `saveTrendEditor` ile ayrıntı + sınıflandırmayı TEK işlemde yazar (kilit, conflict,
sahiplenme, iki denetim satırı; geçersiz terim ya da denetim hatasında hiçbiri yazılmaz). Eski yalnız-ayrıntı
eylemi kaldırıldı ve `updateTrendDetails` sahipli koleksiyonda `category` değiştirmeyi reddeder: eski kolon
yalnız ilişkilerden türetilen bir izdüşümdür. Sezonluk teması, tür kalıcıdan sezonluğa/kampanyaya GEÇERKEN
düzenlenebilir öneri olarak eklenir; bilinçli kaldırılan tema yeniden eklenmez (sezonluk bir koleksiyonda
Sezonluk yoksa form bunu bilinçli kaldırma sayar). Gizli terim yeni atanamaz, mevcut atama korunur ve "(gizli)"
işaretiyle kaldırılabilir. Devralınan atamaların kaynağı `editor` olur.

**`sort_order` ile `dedupe_rank` ayrımı (UYGULANDI: migration 0152 + 0153, aşağıdaki "Uygulanan" notu):** F3'te bir koleksiyon birden çok
temadaysa yalnız bir şeritte görünür. Bugünkü sayfa Sezonluk şeridini önce çizer ama Öğrenci'yi önce seçer;
`sort_order` çizim sırasıdır ve tekilleştirme önceliğini taşıyamaz (Sezonluk 10 < Öğrenci 20 olduğundan
`sort_order`la tekilleştirmek çıktıyı değiştirir). Öğrenci önceliği KODA gömülmeyecek; veri olacak.
Önerilen eklemeli şema (migration 0152, `-- kind: schema` + ayrı `-- kind: data` tohumu):
`ALTER TABLE trend_term ADD COLUMN dedupe_rank INTEGER NOT NULL DEFAULT 100 CHECK (dedupe_rank >= 0)`;
tohum: `ogrenci` = 10, diğerleri 100 (küçük değer önce). Tekilleştirme: `dedupe_rank`, eşitlikte `sort_order`,
sonra `id`. Geçiş uyumluluğu: sütun varsayılanlıdır, eski kod okumaz (kural 14: önce ekle); `arilla_app` için
`GRANT UPDATE (dedupe_rank)`; `verify-schema` yetki satırı; Drizzle + `schema.sql`; `trend_term`a yeni sütunu yazan
tek yer terim oluşturma/düzenleme servisleridir (alanı yönetim ekranında "Tekilleştirme önceliği" olarak
açmak ayrı küçük iş). Geri alma: sütun kullanılmadan kalır, veri kaybı yok. Reddedilen: `sort_order`ı ters
çevirmek (her sıra değişikliği sayfa çıktısını bozar); türetilmiş özgüllük (üyelik sayısı; belirsiz ve
kararsız). F3 testi: aynı veriyle eski ve yeni okuma çıktısı birebir.

**Uygulanan (0152, 0153):** `trend_term.dedupe_rank INTEGER NOT NULL DEFAULT 100 CHECK (>= 0)` (0152, şema;
`arilla_app` için yalnız `UPDATE (dedupe_rank)`; `verify-schema` yetki satırı), başlangıç verisi `ogrenci` = 10
(0153, veri). 0153 yeniden çalışırsa editörü EZMEZ: yalnız değer hâlâ 100 ve denetimde o terim için
`trend_terms.priority` kaydı YOKSA uygular. Kodda terim adına bağlı öncelik yoktur: saf sıralama
`compareForDedupe` (`dedupe_rank`, `sort_order`, `id`) yalnız veriye bakar; okuma yolu F3'te bunu kullanır
(bugün `/trendler` değişmedi). Yönetim: yalnız temalarda "Tekilleştirme önceliği" (0–9999; düşük sayı yüksek
öncelik); `setTrendTermPriority` yalnız tema kabul eder, `expectedRank` ile conflict, `trend_terms.priority`
denetimi aynı işlemde; `sort_order` değişmez.

## F3: herkese açık okuma geçişi (uygulandı, bayrak KAPALI gönderilir)

- **Bayrak:** `TRENDS_TERM_READ=on` (varsayılan kapalı; yeni altyapı yok, mevcut ortam-bayrağı kalıbı).
  Kapalıyken sayfa verisi eski `category`/`trend_type` sütunlarından AYNI modele (`PublicTrendsPage`:
  taksonomi + her koleksiyonun üyeliği) türetilir; açıkken `trend_term`/`trend_term_link`'ten okunur.
  Geri alma = bayrağı kapatmak; veri ve şema değişmez. Terim tabloları yoksa bayrak açık olsa da eski yola
  düşer (uyarı loglanır). Ana sayfa ve sitemap `getPublicTrends`'i kullanmaya devam eder (değişmedi).
- **Sorgular:** koleksiyon listesi (görünürlük, ≥4 gösterilebilir ürün, yayın, `sort_order`, sayım) ve
  küçük resimler eskisiyle AYNI; üzerine SABİT iki sorgu (görünür terimler + listedeki koleksiyonların
  bağları). Koleksiyon sayısından bağımsız, N+1 yok (testle sabitlendi).
- **Sunum:** sabit `TREND_TOPICS`/`TREND_THEMES` ve `trendTopic`/`trendThemes` adaptörü kaldırıldı. Sekmeler
  görünür kategoriler `sort_order` sırasında (boş/gizli yok); ana kategori üyeleri ikincillerden ÖNCE.
  Tema şeritleri `sort_order` sırasında; bir koleksiyon yalnız tek şeritte: `pickDedupeTheme`
  (`dedupe_rank`, `sort_order`, `id`). Öğrenci/Sezonluk için kod kuralı yok. Öne Çıkanlar bağımsız (`featured`).
  Kategorisiz/temasız koleksiyon eski `category`ya DÜŞMEZ; yalnız "Tüm koleksiyonlar"dadır. Etiketler DB'den;
  tema açıklamaları slug'a göre arayüz metnidir (tanımsız tema açıklamasız).
- **Eski adresler:** `#trend-moda`, `#trend-guzellik`, `#trend-now|seasonal|ogrenci` ve 0316 dönemi
  `#trend-guzellik-bakim|teknoloji|otomobil-aksesuar` yeni slug'lara/şeritlere yönlenir (`trend-taxonomy.ts`).
- **Erişilebilirlik:** sekme çubuğu zaten yatay kaydırılırdı; seçili sekme (tık/ok/Home/End/adres çapası)
  artık görünür alana kaydırılır. Klavye deseni değişmedi.
- **Beklenen farklar (bayrak açılınca):** etiketler DB'den gelir (ör. Öğrenci şeridi "Öğrencilere Özel",
  "Güzellik & Kişisel Bakım"); bilinçli kategorisiz koleksiyon artık eski `category`dan sekme almaz;
  ikincil kategori ve yeni terimler görünür. Bunun dışında koleksiyon kümesi, sırası ve sayıları aynıdır.
- **Açma kapısı (değişmedi):** staging'de 0149–0153 + `/yonetim/trendler/denetim` `clean`; ardından
  `TRENDS_TERM_READ=on`.

## Tema açıklaması (0154, 0155) ve bilinçli kategorisiz koleksiyon teşhisi

- **Şema (0154, eklemeli):** `trend_term.description TEXT NULL`, CHECK: yok ya da 1–200 karakter ve baş/sonda
  boşluk yok. Boş metin saklanmaz; servis boşluk dizilerini tek boşluğa indirir, kırpar, boşu NULL yapar.
  `arilla_app` yalnız `UPDATE (description)` alır; `verify-schema` satırı ve `schema.sql` güncel.
- **Veri (0155):** Sezonluk ve Öğrenci'nin mevcut metinleri (`trend-copy.ts`) taşınır. Yeniden çalışma editörü
  EZMEZ ve bilinçli kaldırmayı geri getirmez: yalnız açıklama NULL VE o terim için `trend_terms.description`
  denetim kaydı YOKSA uygular (editör bir kez değiştirdiyse ya da kaldırdıysa kayıt vardır).
- **Servis:** `setTrendTermDescription` (yalnız tema; `expectedDescription` ile conflict; gerekçe zorunlu;
  `trend_terms.description` denetimi aynı işlemde; yetki `trends.manage`). `createTrendTerm` temada isteğe bağlı
  açıklama alır (denetim `after`'ında); kategoride açıklama reddedilir.
- **Yönetim:** yalnız temalarda "Açıklama" sütunu, oluşturma ve düzenleme diyaloğunda isteğe bağlı alan ve
  karakter sayacı (n/200).
- **Okuma:** `PublicTrendTerm.description` DB'den; `TREND_COPY.themeDescriptions` ve slug'a bağlı arama
  kaldırıldı. Yoksa şeritte alt metin çizilmez. Bayrak kapalıyken eski taksonomi (`LEGACY_TAXONOMY`) aynı iki
  metni taşır: eski davranış korunur.
- **Teşhis (E2E "sapma var"):** bilinçli kategorisiz koleksiyon GEÇERLİDİR. Uygulama yolunda
  (`setTrendClassification` boş küme) koleksiyon sahiplenilir, `category` `genel` olur ve denetim temiz kalır.
  E2E'deki sapma HATALI FIXTURE'dendi: test sahip rolüyle ham `DELETE FROM trend_term_link` yaptı; sahiplenme
  tetikleyicisi yalnız `arilla_app` yazımında çalıştığından koleksiyon sahipsiz kaldı ve `category = moda` iken
  ilişkisi yoktu: denetim bunu doğru olarak `primary_mismatch` (sahipsiz sapma) saydı. Denetim mantığı, eski
  kolon projeksiyonu ve sahiplenme tetikleyicisi doğru çalışıyor. Çekirdek testle sabitlendi (iki yol).
  Ayrıca iki e2e dosyası aynı DB'de arka arkaya koşunca bu fixture diğer testin denetimini kirletir; dosyalar
  ayrı DB'de koşturulur.

## Staging doğrulama hazırlığı (karar 0148 ile)

- **CLI:** `packages/db/scripts/trend-term-audit.ts` (`pnpm --filter @arilla/db db:trend-audit`): çekirdeğin
  mevcut `auditTrendClassificationEquivalence` denetimini salt okunur oturumda çağırır; yeni algoritma yok.
  Saf kısım `trend-term-audit-lib.ts` (özet + çıkış kodu + hata sınıfı). Çıkış 0 temiz, 1 gerçek sapma/ilişki
  bütünlüğü ihlali, 2 bağlantı/şema/beklenmeyen hata. Çıktı tek satır JSON; yalnız toplulaştırılmış sayılar.
- **Bütünlük sayaçları** (denetime ek, yeni sınıflandırma değil): rol/tür uyumsuz bağ, çoklu ana kategori
  (DB kısmi benzersiz indeksiyle zaten engelli; sayaç kanıt), koleksiyonsuz sahiplik. Gizli terime bağ ve
  bilinçli kategorisiz sahipli koleksiyon yalnız bilgi sayısıdır, başarısızlık değildir.
- **Staging:** `pg-staging-verify --trend-audit` migrate + verify-schema sonrası aynı ağsız kopyada çalıştırır;
  sapma/ihlal raporu `ok=false` yapar ve betiği durdurur. Migrate imajına yalnız iki çekirdek dosyası girer.
- **Test yalıtımı:** iki e2e dosyası kendi TAG'li koleksiyonlarını (bilerek sahipsiz/sapmalı fixture dahil)
  `afterAll` ile siler; aynı DB'de art arda koşunca denetim temiz kalır. İddialar değişmedi.

## Dar kapsamlı doğrulama planı (tam staging disk nedeniyle yapılamıyor; PLAN, henüz uygulanmadı)

**Durum (2026-12-18):** üretim DB'si 168,5 GiB; VPS'te boş 159 GiB; `pg-staging-verify` eşiği
`2 × DB + 2 GiB` ≈ 339 GiB. Tam yedek geri yüklemesi yapılamaz; ek disk/VPS alınmaz, canlı veri silinmez,
güvenlik sınırları gevşetilmez. Karar: gerçek Trendler verisiyle eşdeğerliği YEREL izole DB'de yeniden
oynatarak doğrula (seçenek B). Tam staging'in YERİNE GEÇMEZ; kapsam farkı aşağıda.

**Bağımlılık incelemesi (0149–0155):**
- Tablolar: `trend_term`, `trend_term_link` (FK: `trend`, `trend_term` kind-bileşik), `trend_term_ownership`
  (FK: `trend`); görünüm `trend_classification`; fonksiyonlar `trend_term_link_claim_ownership` (tetikleyici,
  `current_user='arilla_app'`), `trend_term_sync_legacy`, `trend_term_legacy_desired`, `trend_term_sync_trigger`
  (SECURITY DEFINER); `trend` üzerinde `trend_term_sync_ins/upd` tetikleyicileri; kolon yetkileri `arilla_app`.
- Okunan dış tablolar: yalnız `trend` (0149 sahiplenme, 0150/0151 geri doldurma) ve `admin_audit_event`
  (0153/0155 "editör dokundu mu" koruması). `trend_product`, `product`, katalog, `app_user` migration zincirine
  GİRMEZ. `trend` başka tabloya FK vermez (kendi başına tam).
- Roller: `arilla` (sahip) ve `arilla_app` yerelde bootstrap edilir; üretim rol adı ön kontrolle doğrulanır.

**Minimum veri kapsamı:** yalnız `trend` satırlarının eski sınıflandırma alanları:
`id, category, trend_type, status, featured, sort_order, active_from, active_until, created_at, updated_at`
(+ `schema_migration` dosya adları). Eşdeğerlik yalnız `category`/`trend_type` ile ilişkilere bağlıdır.
`slug`, `title`, `description`, `hero_image_url` ÇEKİLMEZ; yerelde yer tutucuyla (`trend-<id>`, `t<id>`, `d`)
doldurulur. `trend_product`/katalog çekilmez. Kişisel veri ve sır yoktur (kullanıcı, oturum, e-posta,
`admin_audit_event` içeriği çekilmez). Hacim: onlarca-yüzlerce satır (KB düzeyi).

**Yeniden oynatma (yerel izole DB, ana DB'ye dokunmadan):**
1. Üretim defterindeki dosya adları (`schema_migration`) okunur; beklenen: 140 dosya, son 0148 (2026-12-18 ön kontrolü: 140 / `0148_source_product_description.sql`, depodaki 0149 öncesi dosya sayısıyla aynı; adlar okunurken birebir karşılaştırılır, fark çıkarsa dur).
2. İzole DB'de 0148'e kadar migrate (geçici paket kopyasında `migrations/0149+` çıkarılmış; depo değişmez),
   `bootstrap-app-role` + `partitions`.
3. `trend` satırları (aynı `id`'lerle, `OVERRIDING SYSTEM VALUE`) yer tutucu metinlerle yüklenir. Bu noktada
   0149 tabloları YOKTUR: üretimdeki sıra birebir (önce veri, sonra 0149→0155).
4. Tam `migrate` (0149–0155) + `verify-schema` + `trend-term-audit` (CLI): beklenti çıkış 0; tüm koleksiyonlar
   `unowned`, sapma 0, ilişkiler 0151 geri doldurmasından.
5. Ek kanıtlar: koleksiyon başına ilişki sayıları (kategori/tema dağılımı), her koleksiyonun eski `category`
   ve `trend_type` değerinin ilişkilerden yeniden türetilmesi (audit zaten yapar), 0155 yeniden çalıştırma
   güvenliği, sahiplenme: uygulama rolü yazısı sonrası sahiplik oluşur.
6. İsteğe bağlı 2. aşama (yalnız gerekirse): sayfa çıktısı birebirliği için `trend_product` sayıları
   (`trend_id, sort_order`) çekilip yerelde SAHTE ürünlerle eşlenir; ürün/katalog verisi yine çekilmez.

**Üretim üzerindeki yük ve risk:** tek bir salt okunur `SELECT` (`trend`, yüzlerce satır; `AccessShareLock`,
ms düzeyi) + `schema_migration` dosya adları. Oturum: `arilla_app` (en az yetki), `default_transaction_read_only=on`,
`lock_timeout=1s`, `statement_timeout=5s`. Tablo kilidi yazmayı engellemez. Düşük trafik penceresi seçilir.
Risk: yanlış rol/oturumla yazma → salt okunur oturum ve `arilla_app` yetkisi bunu engeller. Çıktı yalnız
yerel dosyaya gider, günlüğe/sohbete yazılmaz.

**Tam staging'e göre kapsam farkları (kapatılmayanlar):** gerçek tablo boyutlarında migration süresi ve kilit
davranışı; `lock_timeout` altında gerçek eşzamanlı yük; üretim DB'sinin tam şema/izin/uzantı durumu (yalnız
migration defteri ve kullanılan tablolar doğrulanır, tam `pg_dump --schema-only` karşılaştırması ayrıdır);
`trend_product`/ürün ilişkili sayfa çıktısı (2. aşama dışında); `pg_amcheck`/yedek bütünlüğü; bölümleme ve
indeks davranışı. Bu yüzden 0149–0155 üretime ALINMADAN önce şu ek önlemler korunur: migration'lar eklemeli
(`kind:` başlıklı, `lock_timeout` 5 sn), `TRENDS_TERM_READ` kapalı, geri alma = bayrak kapalı kalır (eski kod
yeni tablolara bakmaz).

### Geri alma: bayrak geri alması ve migration geri alması ayrıdır

- **Bayrak geri alması (`TRENDS_TERM_READ=off`, varsayılan):** yalnız /trendler OKUMA yolunu eski sütunlara
  (`trend.category`, `trend_type`) çevirir. Anında ve veri kaybı olmadan geri alınır; yeni tablolar, ilişkiler
  ve yönetim ekranı yerinde kalır. Okuma geçişinin tek geri alma yoludur.
- **Migration geri alması YOKTUR (eklemeli, kural 14):** 0149–0155 tablo/kolon/tetikleyici ekler, hiçbir şeyi
  silmez; eski kod bu nesnelere bakmaz, bu yüzden uygulanmış migration'lar bayrak kapalıyken zararsız kalır.
  `0150` tetikleyicileri eski admin yazmalarını ilişkilere yansıtır (eski `category` yazımı çalışmaya devam eder).
  Nesneleri kaldırmak yeni bir `contract` migration'ı (ayrı karar) gerektirir; acil durumda bayrak yeterlidir.
  Veri düzeltmesi gerekiyorsa `source = 'migration'` ilişkileri silinip `trend_term_sync_legacy` yeniden
  çağrılabilir (editör değişikliği olmayan, sahiplenilmemiş koleksiyonlar için).
- **Sıra:** migration'lar dağıtımla uygulanır → `trend-term-audit` çıkış 0 → `TRENDS_TERM_READ` açılır →
  sorun olursa yalnız bayrak kapatılır. Migration'lar bayrağı açmadan önce üretimde bir süre kalabilir.

### Dar kapsamlı doğrulama sonucu (2026-12-18, üretim snapshot'ı 20:09 UTC; yalnız toplulaştırılmış)

Üretim `0148`'deydi (140 dosya, depoyla birebir). 51 koleksiyonun eski sınıflandırma alanları yerel izole DB'ye
0148 durumunda yüklendi (yer tutucu metin), 0149–0155 uygulandı: `verify-schema` geçti; `trend-term-audit` çıkış 0
(51/51 sahipsiz, sapma 0, bütünlük ihlali 0, beklenen kayıp 0); kaynak = hedef = audit = 51. İlişkiler kaynak
dağılımıyla birebir: Moda 25, Güzellik 12, Ev & Yaşam 6 ana kategori; Öğrenci teması 5, Sezonluk teması 21 üye;
1 koleksiyon (genel/evergreen) ilişkisiz (beklenen). 0151/0153/0155 yeniden çalıştırma durumu değiştirmedi;
`arilla_app` yazısı sahiplenir, eski `category` yazısı yansır ama sahiplenmez, sahipli koleksiyonda ilişkileri ezmez.
Kapsam farkları yukarıdaki listeyle aynıdır (tam staging değildir).


## Kapanış notu

- PR #671 birleşti ve dağıtıldı; `TRENDS_TERM_READ=on` üretimde açık, üretim denetimi (`trend-term-audit`) temiz.
- Kapsam farkları yukarıdaki listeyle aynıdır (tam staging değildir).
- **Görsel kabul (önceki oturumda yapıldı):** masaüstü açık tema, masaüstü koyu tema ve 400 px mobil koyu tema. Bu üçü bu notta bildirilen kayıttır; yeniden ölçülmedi.
- **Doğrulanmayan, açık bırakılanlar:** mobil açık tema ve yönetim paneli kabulü (kategori/tema yönetimi). Gerçek tarayıcıda ayrıca yapılır; sonuç buraya eklenir.
- Koyu tema medya yüzeyi çalışması bu kararın parçası değildir; ayrı dalda (`feat/trends-dark-media-surface`) bekler ve ayrıca değerlendirilir.
- Kapak yükleme sözleşmesi karar 0318'dedir; kategori/tema sistemi kapak alanlarına dokunmaz.
