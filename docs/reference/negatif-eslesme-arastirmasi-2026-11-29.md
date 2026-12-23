# Negatif eşleşme, ana ürün–aksesuar ilişkisi ve bağlamsal istisnalar — araştırma ve uygulama planı

Tarih: 29 Kasım 2026 · Kaynak: `main` @ `cd4be05c` (salt okunur inceleme; çalışma dalı main'in 48 commit gerisinde
olduğu için kod `git archive main` kopyasından okundu) · Kod, migration, PR, deploy, ücretli çağrı: **yok**.
Tek deney: mevcut saf fonksiyonların (`accessory-guard.ts`, `product-type.ts`) yerelde örnek sorgu/başlıkla
çağrılması (DB'siz, modelsiz). Prod gerçekleri yeniden ölçülmedi; hafızadaki 13 Kas ölçümleri kullanıldı.

Karar: **0225** · migration: **0122** (rapor yazıldığında 0210/0117 önerilmişti; main ilerledi).

---

## 0. Özet

- Bugün aksesuar koruması **tek, global, kod içine gömülü** bir kelime listesi ailesidir (5 ayrı liste + Python
  tarafında 6. bir küme). Ürün türüne bağlı değil, Almanca yok, sürümü/geri alması/ölçümü yok.
- 0197'nin "sert eleme değil sıra kademesi" ilkesi doğru ve korunmalı; eksik olan **kimin aksesuarı olduğu**
  (ilişki), **sorgunun aksesuarı gerçekten isteyip istemediği** (bağlam) ve **tek kaynaktan tutarlı uygulama**.
- Somut hata sınıfları yerelde doğrulandı (§2): "filtresi yıkanabilir süpürge", "fırçasız matkap", "kılıflı
  telefon" ve hatta **"kılıf olmayan telefon"** korumayı tamamen kapatıyor; anlamsal koruma Türkçe ve Almanca
  aksesuar başlıklarını tanımıyor ("iPhone 15 Kılıf" → aksesuar değil).
- Öneri: **ürün türü × aksesuar sınıfı ilişki modeli** (binlerce kelime değil; ~15–25 evrensel aksesuar sınıfı ×
  ürün türleri), DB'de sürümlü ve derlenmiş tek bir kural anlık görüntüsü, istekte bir kez hesaplanan
  `QueryRulePlan`, ve uzun vadede Python toplu işinin her ürüne yazdığı `product_search_role`. Kurallar
  katalogdan **madencilikle önerilir**, insan yalnızca ilişkiyi onaylar.

---

## 1. Mevcut yetenekler (main)

| Bileşen | Ne yapıyor | Nerede uygulanıyor | Sınır |
|---|---|---|---|
| `lexicon` tablosu (`docs/schema.sql:1452`) | 7 tür (color, category, brand, size, material, style, synonym); `UNIQUE(kind, surface)` | sorgu ayrıştırma, synonym slotları, `negatedTerms` eşanlamlıları | sürüm yok, etkin/pasif yok, kapsam (tür/kategori) yok, dil alanı yok. Prod'da yalnız ~1.108 synonym, kategori satırı yok (13 Kas) |
| `admin/lexicon.ts` + `/yonetim/sozluk` | listele/ekle/düzenle/sil, `dictionary.write` yetkisi, `admin_event` denetimi (önce/sonra), sorunlu sorgu listesi | — | her yazımda **tüm** `query_resolution` silinir; diğer süreçler 5 dk TTL ile görür; geri alma = elle eski değeri yazmak |
| `lexicon-cache.ts` | süreç içi, `Database` başına, 5 dk TTL, tek uçuş | arama + sohbet | sürüm anahtarı yok, süreçler arası anlık geçersizleme yok |
| `semantic/accessory-guard.ts` | `queryWantsAccessory` (TR/EN regex, global), `looksLikeAccessory` (EN, anlamsal), `ACCESSORY_TITLE_PATTERN` (TR/EN güçlü desen), `accessoryTitleDemotionPattern` (+ IntentV2 rolü) | metin: aday dalı ikiye bölünür (ana `LIMIT 1000`, aksesuar `LIMIT 100`) + `accessory_rank` kademesi her üç sıralamada (`finalOrder`); anlamsal-yalnız: aday reddi; hybrid: metin sonucu ×0,3 ile aşağı | tür bağımsız; DE yok; istisna tespiti alt-dize |
| `text-match.ts::accessoryHeadExpr` | başlığın "asıl adı": `+`, ` with `, hediyeli, `-li/-siz` ekli aksesuar sözcükleri atılır | aday dalı + kademe | kural 0197'de ölçüldü (5–140 ms) |
| `product-title-guard.ts` | **tek sert eleme örneği**: kulaklık sorgusunda adaptör/stand/kılıf/kablo… aday sınırından ÖNCE dışlanır; "kulak üstü", "kablosuz" zorunlu desen | metin + anlamsal | yalnız ses cihazı; liste koda gömülü |
| `semantic/product-type.ts` | ~60 tür + 9 ifade, Türkçe baş isim (son kelime), EN edat ("with/without") ayrımı | yalnız anlamsal-yalnız aday ve gölge ölçümünde "başlık türü taşımalı" zorunluluğu | kodda; "koltuk", "powerbank" (charger altında), DE türleri yok; metin yolu kullanmıyor |
| `semantic/hybrid-policy.ts` | anlamsal-yalnız red nedenleri: noise, spec_missing, negated, opposite_attribute, accessory; metin sonucunda olumsuzlanan özellik ×0,2 | hybrid (BGE-M3) | olumsuzluk regex'i yalnız TR (`olmayan|olmasın|değil|hariç|dışında`) |
| `intent/antonyms.ts` | kapalı özellik karşıtları (kablolu↔kablosuz) | IntentV2 doğrulama, hybrid | yalnız özellik, ürün türü değil |
| IntentV2 (0171) | `product_type`, `compatible_with`, `role: main/accessory/part`; "without/olmayan" → `excluded` | rol → `QueryObject.product_role` → kademe kapanır | yalnız `/sohbet?q=` ve bayrak açıkken; sohbet `SearchIntent` rol taşımaz (0197 bilinen sınır) |
| 0208 alternatif terimler | model terimi aksesuar kalıbı taşıyorsa atılır | aday bulma | aynı global listelere bağımlı |
| Python `classify/taxonomy.py` | `ACCESSORY_OF` (9 cihaz kategorisi → aksesuar kategorisi), `ACCESSORY_PREFIXES`, `ACCESSORY_HOSTS` (0142), PART/ACCESSORY/COMPAT kelimeleri; `product_classification.compatible_brands` | toplu kategori sınıflandırma | arama tarafı bunları **kullanmıyor**; kategori kapsamı düşük (13 Kas: 2,66M yayında kategorisiz ürün) |
| Değerlendirme | `eval/multilingual` (tr/en/de aktif; 28 niyet: 4 `accessory_part`, 1 `negation`; yalnız insan etiketi metriğe girer), `bootstrap-queries.json` (Shopify bootstrap), `accessory-ranking.integration.test.ts`, `scale.perf`/`pipeline.perf` | — | aksesuar sızıntısı ve yanlış eleme metriği yok; insan etiketi bekliyor |

Akış tutarlılığı: fallback (`fallback/postgres-provider.ts`) ve sohbet (`chat/search-adapter.ts` →
`searchWithFallback`) aynı `search()` → `scoredCtes` yolunu kullanıyor, yani metin kademesi oralarda da var.
Anlamsal-yalnız/hybrid/gölge ise **farklı** bir sınıflandırıcı (`looksLikeAccessory`) kullanıyor.

---

## 2. Eksiklikler (yerelde doğrulanmış örneklerle)

Saf fonksiyonlar main koduyla çağrıldı (`queryWantsAccessory`, `accessoryTitleDemotionPattern`,
`requiredTypePattern`, `looksLikeAccessory`, `ACCESSORY_TITLE_PATTERN` + `foldForMatch`):

**G1 — İstisna tespiti alt-dize, bağlamsız (yanlış istisna → aksesuar seli).** Korumayı kapatan sorgular:

| Sorgu | Gerçek niyet | Bugün |
|---|---|---|
| filtresi yıkanabilir süpürge | ana ürün (filtre özellik) | koruma KAPALI (`\bfiltre`) |
| fırçasız motor matkap / brushless drill | ana ürün | KAPALI (`firca`, `brush`) |
| standlı makyaj aynası | ana ürün | KAPALI (`\bstand`) |
| lensli kamera | ana ürün | KAPALI (`\blens`) |
| kılıflı telefon | ana ürün (+kılıf) | KAPALI (`\bkilif`) |
| **kılıf olmayan telefon** | ana ürün, kılıf HARİÇ | KAPALI — olumsuzluk tersine çalışıyor |

**G2 — Tür bağımlı ilişki yok.** Örnek başlıkların hepsi hem metin (`ACCESSORY_TITLE_PATTERN`) hem anlamsal
(`looksLikeAccessory`) korumadan geçiyor: "Toz Torbası Philips Uyumlu", "Süpürge Hortumu Uyumlu",
"Universal Power Bank Battery Box Case DIY 18650 Shell", "Perfume Sample Vial 2ml", "Empty Perfume Bottle",
"Koltuk Örtüsü Likralı", "Mobilya Yedek Ayak". Global listeye "torba", "örtü", "şişe" eklemek mümkün değil:
"çanta/torba", "masa örtüsü", "su şişesi" başka türlerde ana üründür. Sorun **kelime değil ilişki**.

**G3 — Almanca sıfır.** "Handyhülle für iPhone 15", "Staubsaugerbeutel", "Displayschutzfolie Panzerglas"
aksesuar sayılmıyor; "staubsauger", "handy ohne hülle" için tür de yok, `ohne` olumsuzluk değil. Almanca
bileşik isimler (Staubsauger**beutel**) kelime sınırlı regex'le yakalanamaz.

**G4 — Metin ve anlamsal sınıflandırıcı tutarsız.** `looksLikeAccessory` katlama yapmıyor ve yalnız İngilizce:
"iPhone 15 Kılıf" metin yolunda aksesuar (kademe 1), anlamsal yolda ana ürün (aday kabul). Aynı ürün hybrid
listede kaynağına göre farklı muamele görüyor.

**G5 — Ürün türü kapsamı.** "koltuk", "staubsauger", "Dyson V15 yedek filtre" (tür yok → zorunluluk yok);
"powerbank" `charger` türüne düşüyor (powerbank ≠ şarj kablosu ayrımı yok).

**G6 — Yönetim/işletim.** Kural sürümü, etkin/pasif, kapsam, toplu geri alma, kural başına isabet sayacı yok;
5+1 liste elle senkron tutuluyor (`ACCESSORY_NOUN`, `WANTS_ACCESSORY`, `STRONG_ACCESSORY_TITLE`,
`product-title-guard ACCESSORY_WORDS`, `accessoryHeadExpr` ek listesi, Python taxonomy).

**G7 — Davranış çeşitliliği.** Sert eleme yalnız kulaklıkta; koşullu eleme hiç yok; kademe tek seviye (0/1).

**G8 — Bağlam kaybı.** Sohbet yolu rol taşımıyor; fallback gevşetme adımları sorgu metnini değiştiriyorsa
`queryWantsAccessory` gevşetilmiş metin üzerinde hesaplanabilir (doğrulanmalı — açık soru).

**G9 — Ölçüm.** Sızıntı ve yanlış eleme metriği yok; çok dilli sette aksesuar/olumsuzluk niyeti 5 adet;
insan etiketi henüz yok.

---

## 3. Alternatif yöntemlerin karşılaştırması

| Yöntem | Doğruluk | Ölçeklenme | Maliyet / risk | Karar |
|---|---|---|---|---|
| A. Global kelime listesi (bugün) | yaygın türde iyi, çapraz türde yanlış pozitif ("pencil case") | kötü: her yeni tür çakışma yaratır | ucuz | **çekirdek olarak kalır** ama yalnız "her türde aksesuar olan" sınıflar için (kılıf, ekran koruyucu, kablo) |
| B. Ürün türü × aksesuar sınıfı ilişkisi | yüksek: "süpürge → toz torbası" yalnız süpürge sorgusunda | iyi: ~20 sınıf × N tür bağlantısı; yüzeyler sınıfta bir kez tanımlanır | DB tabloları + derleme | **önerilen ana model** |
| C. Kategori bazlı negatif (kategori yolu) | kategorili üründe çok yüksek | sınırlı: 2,66M kategorisiz ürün; "aksesuar" moda kökü (0197) | ucuz (`category_id` btree) | **yardımcı sinyal**: yalnız `ACCESSORY_OF`/`ACCESSORY_PREFIXES` gibi doğrulanmış yollar |
| D. Toplu ürün rolü etiketleme (`product_search_role`) | kural + kategori + uyumluluk işareti + (ops.) vektör birleşimi; en tutarlı | iyi: katalog büyüklüğüyle ölçeklenir (kural 3 ruhu) | Python iş, yeni tablo, WAL (0185) | **orta vade**; istek yolunu regex'ten kurtarır |
| E. İstek anında model (sorgu sınıflandırma) | iyi | — | **CLAUDE.md kural 1 ihlali**; yalnız var olan IntentV2 rolü kullanılabilir | reddedildi (yeni çağrı yok) |
| F. Vektör tabanlı "aksesuar yönü" / centroid | umut verici ama kosinüs alaka sırası değil (E4 bulgusu); vektör kapsamı düşük | — | ölçüm gerektirir | **yalnız toplu işte ek kanıt**, istek yolunda değil |
| G. Toplu LLM etiketleme (belirsiz ürünler) | yüksek | iyi (bir kez, saklanır) | ücretli; bu aşamada yapılmaz | **ileride seçenek**, `api_usage` + saklama ile |

Not: 0197 "kategoriye/cihaza özel kelime listesi"ni reddetmişti. Bu öneri onu elle yazılmış cihaz listesi
olarak değil, **evrensel sınıf + ilişki + madencilik** olarak geri getiriyor; 0225 bu reddi açıkça güncellemeli.

---

## 4. Uygulama noktası: retrieval öncesi, birleştirme sonrası, ranking

| Nokta | Artı | Eksi | Öneri |
|---|---|---|---|
| Retrieval öncesi (dal `WHERE`) | 1000'lik sırasız havuzu korur (0197 sel testi) | regex her eşleşen satırda LIMIT'e kadar çalışır; sert eleme yanlış sınıflamada ürünü kaybettirir | **dal bölme** (eleme değil) olarak kalır; desen türe göre daralır |
| Aday birleştirme sonrası (`cand` / anlamsal-yalnız) | metin+anlamsal tek yerde, ≤1100 satırda ucuz | havuzu korumaz | sert ve koşullu eleme burada; anlamsal-yalnız red burada |
| Ranking (`finalOrder`) | geri alınabilir, yanlış sınıflamada ürün kaybolmaz | fiyat sıralamasında kademe yine de alttakini gösterir | `role_rank` 0/1/2 (ana / zayıf aksesuar / güçlü aksesuar); çarpan değil kademe (0197 gerekçesi) |

Davranışların tanımı (tek yerde, tüm yollarda aynı):

- **soft_penalty** (varsayılan): kademe düşer; liste uzunluğu değişmez.
- **conditional_exclude**: aday havuzunda gate'ten geçen **ana ürün sayısı ≥ k** (ör. 10) ise elenir, değilse
  soft_penalty. Ayrıca `lowest_price` / `best_deal` sıralamasında elemeye eğilimli (sızıntının en görünür olduğu yer).
  Mantık: yeterli ana ürün varken aksesuarı göstermenin faydası yok; az varken eleme boş sonuç üretir.
- **hard_exclude**: yalnız (a) anlamsal-yalnız adaylar, (b) sorguda açık olumsuzluk ("kılıf olmayan",
  "ohne Hülle", "without case"), (c) "sertifikalı" kural (etiketli örnekte kesinlik ≥ %98, ör. bugünkü kulaklık
  kuralı). Metin sonucunda varsayılan değildir.

Performans: bugünkü desen ölçümü 5–140 ms (3 terim); çok yüksek frekanslı terim ölçülmemiş (0197). Türe özel
desen genelde **daha kısa** olur (yalnız ilgili sınıflar) → maliyet düşmeli. `product_search_role`'e geçildiğinde
dal filtresi `NOT EXISTS (SELECT 1 FROM product_search_role r WHERE r.product_id = p.id AND r.role > 0)` PK
yoklamasına döner (bitmap heap'te satır başı bir indeks yoklaması); regex'e göre kıyaslanmalı.

---

## 5. Önerilen mimari

```
            (Python toplu iş, services/ingest)                (TypeScript, packages/core)
 katalog ─► kural madenciliği ─► search_rule_candidate ─► admin onayı ─► taslak kurallar
                                                                          │ yayınla (tek işlem)
                                                                          ▼
                                                search_rule_set (sürüm N, compiled jsonb, hash)
          product_search_role ◄─ rol etiketleme işi ◄─┘   │
                 (rule_set_version)                         ▼
                                       istek: QueryRulePlan = plan(sorgu, IntentV2 rolü, snapshot N)
                                              ├─ dal bölme deseni / role kolonu  (metin, bulanık, fallback)
                                              ├─ titlePredicate()                (anlamsal, hybrid, gölge)
                                              └─ role_rank + eleme               (son sıralama, 3 sekme)
```

İlkeler:

1. **Tek sınıflandırıcı, iki çıktı.** Derlenmiş anlık görüntüden hem POSIX regex (SQL) hem TS yüklemi üretilir;
   `looksLikeAccessory`, `ACCESSORY_TITLE_PATTERN`, `product-title-guard` aksesuar listesi bunun içine taşınır.
   Böylece metin/bulanık/fallback/anlamsal/hybrid aynı kararı verir (G4 kapanır).
2. **Kurallar çözümleme önbelleğine gömülmez.** `query_resolution` / `query_interpretation` kural kararlarını
   saklamaz; plan arama anında anlık görüntüden hesaplanır. Böylece kural yayını `query_resolution`'ı silmek
   zorunda kalmaz (bugünkü toplu silme sözlük için kalabilir).
3. **Sınır kuralı korunur.** Python kural tablolarını ve ürünleri okur, `search_rule_candidate` ve
   `product_search_role` yazar; TypeScript okur. Birbirini çağırmazlar. Migration yalnız `packages/db`.
4. **İstek yolunda model yok.** IntentV2 rolü (varsa) yalnız girdi; yeni çağrı eklenmez.

### 5.1 Sorgu tarafı: `QueryRulePlan`

Girdi: katlanmış sorgu, dil ipucu, IntentV2 `role/compatible_with/excluded` (varsa), etkin anlık görüntü.

1. **Baş tür tespiti** — `product-type.ts` mantığı DB'deki tür yüzeyleriyle: TR son isim; EN edat öncesi son
   isim ("drone with camera"); DE bileşik isim için **sonek eşleşmesi** (sorgu belirteci bir tür/sınıf yüzeyiyle
   bitiyorsa: `staubsaugerbeutel` = `staubsauger` + `beutel` → istenen sınıf = dust_bag, baş tür = vacuum).
2. **İstenen sınıf** (koruma o sınıf için kapanır): sınıf yüzeyi baş isim konumunda ("Dyson V15 yedek
   **filtre**"), ya da açık işaretle ("yedek", "uyumlu", "için", "replacement", "for", "Ersatz", "für",
   "passend"), ya da IntentV2 `role ∈ {accessory, part}`.
3. **Özellik sayılan söz** (koruma açık kalır): `-lı/-li/-lu/-lü/-sız/-siz/-suz/-süz` ekli sınıf sözü
   (kılıflı, fırçasız), iyelik ekli söz + sonra gelen baş tür ("filtre**si** yıkanabilir **süpürge**"),
   "with X" / "mit X".
4. **Olumsuzluk**: "X olmayan / X hariç / X değil / X'siz…" (TR), "without X / no X" (EN), "ohne X / kein X"
   (DE) → X sınıfı için **hard_exclude**; asla "istiyor" sayılmaz (G1 son satırı).
5. Çıktı: `{ headType, requested: Set<class>, excluded: Set<class>, rules: [{class, behavior, ruleId}],
   version }` + açıklama (explain/gözlem için).

Öncelik (0197 ile uyumlu): açık olumsuzluk > açık kullanıcı sözü > doğrulanmış IntentV2 rolü > varsayılan.

### 5.2 Ürün tarafı: başlık sınıflandırma

- Başlığın asıl adı (`accessoryHeadExpr` mantığı korunur: `+`, with, hediyeli, -li ekleri) üzerinde sınıf
  yüzeyleri; uyumluluk işareti ("uyumlu", "compatible", "for", "für", "passend für") güçlendirici.
- Baş tür yüzeyi başlıkta **ve** sınıf yüzeyi asıl adda → aksesuar adayı; yalnız sınıf yüzeyi + uyumluluk işareti
  → güçlü aksesuar; başlık yalnız tür yüzeyiyle başlıyor/bitiyorsa ve sınıf yok → ana ürün.
- Kategori sinyali: yalnız doğrulanmış aksesuar yolları (`ACCESSORY_OF` değerleri, `ACCESSORY_PREFIXES`)
  güçlendirici; moda "aksesuar" kökü kullanılmaz (0197).

---

## 6. Veri modeli (öneri; migration 0122+, `docs/schema.sql` önce)

```sql
-- Sürüm: taslak düzenlenir, yayın tek işlemde derlenmiş anlık görüntü üretir. Tek etkin sürüm.
CREATE TABLE search_rule_set (
  version       INT PRIMARY KEY,
  state         TEXT NOT NULL CHECK (state IN ('active','retired')),
  compiled      JSONB NOT NULL,           -- türler, sınıflar, kurallar, derlenmiş desenler
  content_hash  TEXT NOT NULL,
  published_by  BIGINT REFERENCES app_user(id),
  published_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  note          TEXT
);
CREATE UNIQUE INDEX search_rule_set_one_active ON search_rule_set ((true)) WHERE state = 'active';

CREATE TABLE product_type (               -- product-type.ts'nin DB karşılığı
  id            TEXT PRIMARY KEY CHECK (id ~ '^[a-z0-9_]{2,40}$'),
  parent_id     TEXT REFERENCES product_type(id),
  category_paths TEXT[],                  -- isteğe bağlı kapsam (doğrulanmış yollar)
  enabled       BOOLEAN NOT NULL DEFAULT TRUE,
  row_version   INT NOT NULL DEFAULT 1    -- iyimser kilit
);

CREATE TABLE accessory_class (            -- evrensel: case, screen_protector, cable, charger, adapter,
  id            TEXT PRIMARY KEY,         -- filter, hose, dust_bag, spare_part, battery_shell,
  kind          TEXT NOT NULL CHECK (kind IN ('accessory','part','consumable','sample','empty_container','cover')),
  enabled       BOOLEAN NOT NULL DEFAULT TRUE,  -- sample, empty_bottle, slipcover, spare_leg ...
  row_version   INT NOT NULL DEFAULT 1
);

-- Tek yüzey tablosu: tür ve sınıf yüzeyleri, dil başına.
CREATE TABLE search_surface (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_kind    TEXT NOT NULL CHECK (owner_kind IN ('type','class','marker')),  -- marker: uyumlu/for/für
  owner_id      TEXT NOT NULL,
  lang          TEXT NOT NULL CHECK (lang IN ('tr','en','de')),  -- yeni dil = CHECK genişletme
  surface       TEXT NOT NULL,            -- katlanmış biçimde saklanır
  match         TEXT NOT NULL CHECK (match IN ('word','stem','phrase','suffix')),  -- suffix: DE bileşik
  strength      TEXT NOT NULL DEFAULT 'strong' CHECK (strength IN ('strong','weak')),
  enabled       BOOLEAN NOT NULL DEFAULT TRUE,
  source        TEXT NOT NULL CHECK (source IN ('migrated','manual','mined')),
  CONSTRAINT search_surface_uniq UNIQUE (owner_kind, owner_id, lang, surface)
);

-- İlişki + davranış. scope_type NULL = global (kılıf, ekran koruyucu gibi her türde aksesuar olan sınıflar).
CREATE TABLE search_negative_rule (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  scope_type    TEXT REFERENCES product_type(id),
  scope_category_path TEXT,
  class_id      TEXT NOT NULL REFERENCES accessory_class(id),
  behavior      TEXT NOT NULL CHECK (behavior IN ('soft_penalty','conditional_exclude','hard_exclude')),
  min_main_in_pool SMALLINT CHECK (min_main_in_pool BETWEEN 1 AND 100),  -- conditional için
  surfaces      TEXT[] NOT NULL DEFAULT '{text,fuzzy,fallback,semantic,hybrid}',
  enabled       BOOLEAN NOT NULL DEFAULT TRUE,
  source        TEXT NOT NULL CHECK (source IN ('migrated','manual','mined')),
  evidence      JSONB,                    -- madencilik sayıları, örnek ürün kimlikleri, ölçülen kesinlik
  row_version   INT NOT NULL DEFAULT 1,
  updated_by    BIGINT REFERENCES app_user(id),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT search_negative_rule_uniq UNIQUE NULLS NOT DISTINCT (scope_type, scope_category_path, class_id),
  CONSTRAINT conditional_needs_k CHECK (behavior <> 'conditional_exclude' OR min_main_in_pool IS NOT NULL)
);

-- Madencilik önerileri (Python yazar). Onay = search_negative_rule / search_surface satırı.
CREATE TABLE search_rule_candidate (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proposal      JSONB NOT NULL,           -- {type, class, surface, lang}
  stats         JSONB NOT NULL,           -- destek, uyumluluk kaldıracı, fiyat oranı, kategori ayrışması
  status        TEXT NOT NULL CHECK (status IN ('proposed','accepted','rejected','stale')),
  miner_version SMALLINT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_by    BIGINT REFERENCES app_user(id),
  decided_at    TIMESTAMPTZ
);

-- Orta vade: ürün başına rol (Python toplu iş). Ayrı dar tablo: product satırına yazmak WAL üretir (0185).
CREATE TABLE product_search_role (
  product_id    BIGINT PRIMARY KEY REFERENCES product(id) ON DELETE CASCADE,
  role          SMALLINT NOT NULL,        -- 0 ana, 1 aksesuar, 2 parça, 3 sarf/yedek, 4 numune, 5 boş kap
  host_type     TEXT,                     -- hangi türün aksesuarı
  class_id      TEXT,
  basis         TEXT NOT NULL CHECK (basis IN ('title','category','compat','combined')),
  confidence    SMALLINT NOT NULL CHECK (confidence BETWEEN 0 AND 100),
  rule_set_version INT NOT NULL,
  computed_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Ana ürün (çoğunluk) satır yazmaz: yalnız role > 0 yazılır → tablo küçük kalır, yokluk = ana ürün.

-- Gözlem: kural başına günlük sayaç; sorgu metni yok (KVKK).
CREATE TABLE search_rule_day (
  day           DATE NOT NULL,
  rule_set_version INT NOT NULL,
  rule_id       BIGINT,                   -- NULL: plan düzeyi (istisna/olumsuzluk) sayaçları
  path          TEXT NOT NULL,            -- text|fuzzy|fallback|semantic|hybrid
  outcome       TEXT NOT NULL,            -- demoted|excluded|exempt_requested|exempt_feature|negated|kept_low_supply
  n             BIGINT NOT NULL,
  PRIMARY KEY (day, rule_set_version, rule_id, path, outcome)  -- rule_id NULL için COALESCE(0) kullanılmalı
);
```

Notlar:
- Kural düzenlemeleri taslak satırlarda yapılır (`row_version` ile iyimser kilit; iki yönetici aynı satırı
  çakışmadan düzenleyemez). **Yayın**: tek işlemde taslaklar okunur, doğrulanır (regex derlenir, desen uzunluğu
  sınırı, tür çakışması testi), `compiled` üretilir, eski etkin `retired`, yeni `active`; `admin_event`
  önce/sonra hash'i yazar. **Geri alma** = önceki sürümü yeniden `active` yapmak (yeniden derleme yok).
- Dil alanı CHECK ile sınırlı ama kod dil listesi taşımaz (çok dilli eval setindeki ilke).
- `lexicon` tablosu değişmez; synonym/kategori işlevi orada kalır. Mükerrer sistem kurulmaz: tür yüzeyleri
  `product-type.ts`'den, sınıf yüzeyleri bugünkü 5 listeden **taşınır** (source='migrated') ve kod listeleri silinir.

### 6.1 Önbellek ve eşzamanlılık

- Süreç içi önbellek anahtarı **sürüm numarası**. Her istekte değil, en fazla 30 sn'de bir
  `SELECT version FROM search_rule_set WHERE state='active'` (tek satır, PK). Sürüm değiştiyse `compiled` okunur;
  tek uçuş + hata önbelleğe yazılmaz (`lexicon-cache.ts` deseni). Yayından en geç ~30 sn sonra tüm süreçler tutarlı.
- Bir istek planı başından sonuna **tek sürümle** çalışır (plan nesnesi sürümü taşır) → yayın sırasında yarım
  kural seti uygulanmaz.
- Kural yayını `query_resolution`'ı silmez (ilke 2). Kullanıcıya görünen sonuç önbelleği (varsa ISR/HTTP) için
  anahtar sürümü içermeli — mevcut arama sayfalarında sonuç önbelleği olup olmadığı ayrıca doğrulanmalı.
- `product_search_role.rule_set_version` < etkin sürüm olan ürünler için istek yolu **başlık yüklemine düşer**
  (yeniden hesaplama bitene kadar tutarlılık bozulmaz).

### 6.2 İndeks ve sorgu maliyeti

- Kural tabloları küçük (yüzler–birkaç bin satır), indeks ihtiyacı yok; istek yolu zaten yalnız `compiled` okur.
- `product_search_role`: PK yeterli; yalnız `role > 0` satırları (tahmini katalogun %20–50'si — ölçülmeli).
  Yazım toplu ve sıralı (`ON CONFLICT DO UPDATE ... WHERE` değer değiştiyse) → gereksiz WAL yok.
- Metin yolu regex maliyeti: türe özel desen ≤ bugünkü global desen. Risk: çok sınıflı türlerde (telefon: kılıf,
  ekran koruyucu, kablo, şarj, tutucu, lens...) desen uzar; derlemede alternatif sayısı tavanı (ör. 120) ve
  `scale.perf` ölçümü zorunlu. `enable_seqscan=off` + `jit=off` işlem ayarı (0129/0156) aynen geçerli.
- Koşullu eleme ek sorgu gerektirmez: `scored` CTE'sinde `count(*) FILTER (WHERE role_rank = 0) OVER ()` ile
  aynı geçişte hesaplanır (gate sonrası ≤ ~1100 satır).

---

## 7. Katalog ölçeğinde kural üretimi ve bakım (elle binlerce kelime yok)

1. **Tohum (elle değil, taşıma):** bugünkü 5 TS listesi + Python taxonomy + `product-type.ts` → türler,
   ~20 evrensel sınıf, global kurallar. Davranış değişmeden başlar (eşdeğerlik testi).
2. **Madencilik (Python, toplu, modelsiz):** her tür T için başlığında T yüzeyi geçen ürünlerden:
   - uyumluluk işareti ("uyumlu/için/for/compatible/für/passend") ile birlikte sık geçen n-gram'lar
     (kaldıraç = P(işaret | n-gram, T) / P(işaret | T));
   - fiyat ayrışması: n-gram'lı ürünlerin medyan fiyatı / T medyan fiyatı (aksesuar tipik olarak ≪ 1);
   - kategori ayrışması (kategorili alt küme): n-gram'lı ürünlerin aksesuar yollarına düşme oranı;
   - başlık konumu: n-gram asıl adın başında/sonunda mı (TR baş isim sonda, EN başta/sonda).
   Çıktı `search_rule_candidate` (öneri + istatistik + 20 örnek ürün kimliği). Yeni sınıf **önerilmez**; aday
   yüzeyler var olan sınıflara (ya da "yeni sınıf gerekebilir" bayrağıyla) eşlenir. İnsan onayı satır başına
   saniyeler; hedef haftada onlarca karar, binlerce kelime değil.
3. **Çok dillilik:** aynı madencilik TR/EN/DE başlıklarda ayrı çalışır (katalog İngilizce ağırlıklı, DE az);
   DE için sonek eşleşmesi (`match='suffix'`). İsteğe bağlı ileri adım: yüzeylerin toplu çevirisi (ücretli,
   saklanır, `api_usage`) — bu aşamada yok.
4. **Doğrulama kapısı (yayından önce otomatik):**
   - Çakışma: kural T türü sorgusunda ürünlerin > %X'ini (ör. %60) aksesuar sayıyorsa reddedilir
     (muhtemelen ana isim çakışması: "pencil case", "su şişesi").
   - Örnek etiket: kural başına 30–50 ürünlük örnek, insan etiketi; kesinlik ≥ %95 soft, ≥ %98 hard için.
   - Sorgu günlüğü farkı: `search_query_day` en sık sorgularında (metin değil `query_norm` düzeyinde, mevcut
     KVKK kurallarıyla) önce/sonra ilk 10 farkı → admin önizlemesi.
5. **Bakım:** haftalık madencilik yeniden koşar; destek düşen/kaybolan kural `stale`; yeni besleme (AliExpress,
   HB, Shopify) eklendiğinde rol işi artımlı (`search_outbox` deseni ya da `updated_at` damgası) çalışır;
   kural başına sayaçlarda ani değişim (ör. demoted oranı ×3) alarm adayıdır.

---

## 8. Değerlendirme planı

**Veri setleri**
1. Mevcut `eval/multilingual` (28 niyet, tr/en/de) — insan etiketi geldiğinde ana ölçüt.
2. Yeni **negatif kural seti** (aynı şema, `intent_type` = `accessory_part`/`negation`/`natural_language`):
   ~30 tür × 6–8 kalıp ≈ 200–250 sorgu; her sonuç için 0–3 alaka **ve** `role` etiketi (ana/aksesuar/parça).
   Adaylar gerçek katalog havuzundan (mevcut `pool-provenance` yöntemi).
3. Otomatik vekil: `product_search_role` (yalnız yüksek güvenli) ile etiketsiz geniş sorgu kümesinde sızıntı tahmini.

**Metrikler** (her yol için ayrı: text, fuzzy, fallback, semantic-only, hybrid; her sıralama: best_match,
balanced, lowest_price, best_deal)
- Precision@5, Precision@10 (alaka ≥ 2), Recall@10 (etiketli ilgili havuz içinden), nDCG@10 (mevcut metrics.ts).
- **Aksesuar sızıntısı@10** = ana ürün niyetli sorguda ilk 10'daki aksesuar/parça oranı.
- **Yanlış eleme oranı** = ilgili (≥2) ve rolü "ana" olup kural yüzünden elenen ya da ilk 10'dan kademeyle düşen
  ürün / ilgili ana ürün. Ayrı: **istenen aksesuar kaybı** (aksesuar niyetli sorguda elenen istenen aksesuar).
- **Boş sonuç oranı** değişimi (conditional_exclude'ün yan etkisi).
- p50/p95 gecikme: `scale.perf.integration.test.ts` + `pipeline.perf` yerel (1M+ sentetik); prod'da yalnız
  kullanıcı onayıyla salt okunur `EXPLAIN (ANALYZE, BUFFERS)` en sık 20 sorguda.
- Kural başına: uygulanma, istisna, eleme sayısı (`search_rule_day`).

**Yöntem:** `SEARCH_RULES_MODE=off|shadow|on`. Gölgede plan hesaplanır, sayaçlar yazılır, sonuç değişmez;
yerel eval ile A/B (eski sınıflandırıcı vs yeni). Kabul ölçütü örneği: sızıntı@10 ≥ %50 azalma, yanlış eleme
≤ %1, P@10 düşmez, p95 artışı ≤ 15 ms.

---

## 9. Regresyon senaryoları

| # | Sorgu | Beklenen |
|---|---|---|
| 1 | telefon / iphone 15 | ana ürün önce; kılıf/ekran koruyucu kademe 1 |
| 2 | iphone 15 kılıf / handyhülle iphone 15 / iphone 15 case | kılıflar; koruma kapalı |
| 3 | kılıflı telefon | telefon (+kılıf seti) ana; çıplak kılıf kademede |
| 4 | kılıf olmayan telefon / handy ohne hülle / phone without case | kılıf **elenir** |
| 5 | süpürge / staubsauger / vacuum cleaner | hortum/filtre/toz torbası kademede |
| 6 | Dyson V15 yedek filtre / V15 filter replacement / Dyson V15 Ersatzfilter | filtreler önce; model kodu (spec) korunur |
| 7 | filtresi yıkanabilir süpürge | süpürge ana; filtre ürünleri kademede (bugün bozuk) |
| 8 | süpürge toz torbası / staubsaugerbeutel | toz torbası; DE bileşik isim |
| 9 | powerbank / 20000 mah powerbank | boş pil kutusu, 18650 shell, devre kartı kademede/elenir (conditional) |
| 10 | powerbank kutusu diy | kutu istenir |
| 11 | parfüm / erkek parfüm | numune, boş şişe kademede |
| 12 | parfüm numune / boş parfüm şişesi / perfume sample | numune / boş şişe istenir |
| 13 | koltuk / üçlü koltuk | koltuk örtüsü, yedek ayak kademede |
| 14 | koltuk örtüsü / sofa cover | örtü istenir |
| 15 | fırçasız matkap / brushless drill / standlı ayna / lensli kamera | koruma açık (bugün bozuk) |
| 16 | güneş koruyucu krem / pencil case / su şişesi / masa örtüsü | **ana ürün**; aksesuar sayılmaz (çakışma) |
| 17 | iPhone 15 + kılıf hediyeli (başlık) | ana ürün (0197 korunur) |
| 18 | uzun doğal dil: "annem için yıkanabilir filtreli, sessiz, 5000 TL altı dikey süpürge arıyorum" | süpürge; fiyat filtresi; filtre özellik |
| 19 | uzun doğal dil aksesuar: "eski Dyson V11'ime uyan ucuz bir hortum lazım" | hortum istenir; "ucuz" fiyat sıralaması |
| 20 | çok dilli karışık: "samsung s24 hülle siyah", "dyson v15 filter yedek" | dil karışımında istek tespiti |
| 21 | fiyat sıralaması: telefon + `lowest_price` / `best_deal` | ilk sayfada aksesuar yok (conditional) ya da kademede |
| 22 | az arzlı tür: nadir cihaz, katalogda 2 ana ürün + 40 aksesuar | ana ürünler önce; aksesuar **elenmez** (k eşiği altında) |
| 23 | araç/oto sorgusu ("araba telefon tutucu", "oto süpürge") | oto alanı mevcut istisnası korunur |
| 24 | oyuncak araba / bebek arabası | ifade önceliği (`PHRASES`) korunur |
| 25 | sohbet takip turu: "kılıfı da göster" | sohbet yolunda istek tespiti (0197 bilinen sınırı) |
| 26 | fallback gevşetme adımında 1, 5, 7 | gevşetilmiş metinde karar değişmez |
| 27 | anlamsal-yalnız TR aksesuar başlığı ("iPhone 15 Kılıf") ana ürün sorgusunda | anlamsal yolda da reddedilir (bugün bozuk) |

Eşleştirme regresyon setleri gibi bu tablo da `packages/core` birim/entegrasyon testi olarak sabitlenmeli.

---

## 10. Yönetim paneli genişletmesi (`/yonetim/sozluk`)

Mevcut ekran ve yetki modeli korunur; sekmeler eklenir:

1. **Sözlük** (bugünkü `lexicon` CRUD — değişmez).
2. **Ürün türleri**: tür, üst tür, dil başına yüzeyler, kategori kapsamı, etkin/pasif.
3. **Aksesuar sınıfları**: sınıf, tür (accessory/part/consumable/sample/empty_container/cover), yüzeyler (TR/EN/DE, eşleşme biçimi, güç).
4. **Kurallar**: tür × sınıf matrisi görünümü (satır tür, sütun sınıf, hücre davranış rozeti); hücre tıklayınca
   davranış, k eşiği, uygulanan yollar, kanıt.
5. **Öneriler**: `search_rule_candidate` kuyruğu; istatistik + örnek ürünler; Kabul / Reddet / Sınıf değiştir.
6. **Önizleme**: sorgu yaz → `QueryRulePlan` (baş tür, istenen/özellik/olumsuz sınıflar) + taslak vs etkin
   ilk 10 farkı (modelsiz, mevcut arama; `queryContentIneligibility` geçerli).
7. **Sürümler**: yayın (taslak farkı + doğrulama kapısı sonucu), geçmiş, **geri al** (önceki sürümü etkinleştir),
   kural başına son 7/30 gün sayaçları.

Yetki: düzenleme `dictionary.write`; yayın/geri alma için yeni `search_rules.publish` (iki aşamalı: düzenleyen ≠
yayınlayan isteğe bağlı). Her işlem `admin_event` (önce/sonra, sürüm hash'i). Etkiler 12M satırda canlı regex ile
hesaplanmaz; madencilik işinin istatistikleri ve rol tablosu sayımları gösterilir.

---

## 11. Riskler

| Risk | Etki | Azaltım |
|---|---|---|
| Ana isim çakışması (case, cover, şişe, örtü) | doğru ürün kademede | sınıf tür kapsamlı; çakışma kapısı; global kural yalnız güçlü yüzeyler |
| Yanlış eleme (hard/conditional) | ürün kaybı | varsayılan soft; hard yalnız olumsuzluk/sertifikalı; k eşiği; gölge ölçüm |
| Desen büyümesi → regex maliyeti | p95 | alternatif tavanı, `scale.perf`, rol tablosuna geçiş |
| Rol tablosu bayatlığı | tutarsızlık | `rule_set_version` karşılaştırması → başlık yüklemine düşüş |
| WAL/yedek boyutu (0183/0185) | operasyon | dar tablo, yalnız role>0, değişmeyen satır yazılmaz |
| DE bileşik isim yanlış bölme ("Hüllenlos"?) | yanlış istek tespiti | sonek eşleşmesi yalnız bilinen tür+sınıf yüzey çiftiyle |
| Kural setinin istek yoluna yeni bağımlılık eklemesi | hata durumunda arama | anlık görüntü okunamazsa kodda derli son bilinen sürüm (gömülü yedek) ile devam; arama asla düşmez |
| 0197'deki "cihaza özel liste" reddi | karar tutarlılığı | 0225 bunu ilişki+madencilik modeliyle açıkça günceller |

---

## 12. Aşamalı geliştirme sırası (her PR tek klasör — CLAUDE.md)

| Faz | Klasör | İçerik | Davranış değişimi |
|---|---|---|---|
| P0 | `docs` | karar 0225 (bu rapor özeti), `docs/schema.sql` taslağı, eval seti tanımı | yok |
| P1 | `packages/core` (eval) | negatif kural eval seti + sızıntı/yanlış eleme metrikleri + §9 regresyon testleri (bugünkü davranışı pinler, bozuk olanlar `todo`) | yok |
| P2 | `packages/core` | 5 listenin tek kod modülünde birleşmesi (`search/rules/`), `QueryRulePlan` kod içi veriyle; G1 (özellik/olumsuzluk), G3 (DE), G4 (anlamsal TS yüklemi = SQL deseni) düzeltmeleri; `SEARCH_RULES_MODE` gölge | ölçülerek, bayrakla |
| P3 | `packages/db` | migration 0122: §6 tabloları + kod listelerinin taşınması (seed) | yok |
| P4 | `packages/core` | repository + sürüm anahtarlı anlık görüntü önbelleği + gömülü yedek; tür bağımlı kurallar; koşullu eleme; `search_rule_day` sayaçları; explain | gölge → on |
| P5 | `apps/web` | `/yonetim/sozluk` sekmeleri (§10) | yönetim |
| P6 | `services/ingest` | madencilik işi → `search_rule_candidate`; `product_search_role` toplu işi (önce yerel, sonra prod onayıyla) | yok |
| P7 | `packages/core` | dal bölme ve kademenin `product_search_role`'e geçmesi (bayat ise başlık yüklemi) + perf karşılaştırması | ölçülerek |
| P8 | `services/ingest` / ops | haftalık zamanlayıcı, sayaç alarmları | — (zamanlayıcı kurulumu ayrı onay) |

P1–P2 tek başına G1/G3/G4'ü kapatır ve DB'siz geri alınabilir; altyapı yatırımı (P3+) P1 ölçümleri gerekçelendirirse yapılır.

## 13. Açık sorular

1. Fallback gevşetme adımları `query.text`'i değiştiriyor mu (aksesuar kararı gevşetilmiş metinde mi alınıyor)?
2. Arama sonuç sayfalarında kural sürümünü anahtara katması gereken bir HTTP/ISR önbelleği var mı?
3. `role > 0` ürün oranı (rol tablosu boyutu) — ilk madencilik koşusunda yerel katalogda ölçülecek.
4. Koşullu eleme için k eşiği (10?) ve `lowest_price`'ta varsayılan eleme ürün kararı mı?
5. Almanca hedef katalog payı: DE yüzeylere ne kadar yatırım (şimdilik sorgu tarafı + temel sınıflar).
