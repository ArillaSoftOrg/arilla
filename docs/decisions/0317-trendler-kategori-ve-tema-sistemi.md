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
