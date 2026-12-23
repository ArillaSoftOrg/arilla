# 0288 — Doğrulanmış Trendyol kategori kimliği ile ürün sınıflandırması

**Tarih:** 12 Aralık 2026 · **Durum:** kabul edildi (kullanıcı isteği); **hiçbir üretim verisi yazılmadı**, uygulama
bayrağı/komutu elle ve onayla çalıştırılır. Migration yok.
**İlişkili:** 0286 (zengin ürün anlık görüntüsü), 0153 (ağaç entegrasyonu), 0154 (kapsam), 0161 (kaynak üst kategori
yazımı), 0118/0119 (izin ve kota).

## Bağlam

Ürün sayfasından okunan `categoryTree` kimlikleri (`source_product_snapshot.category_external_id`) 3.867'lik
`external_category` ağıyla birebir eşleşir; her düğümün `external_category_map` satırı bir ManiCepte kategorisini
gösterir (0153). Bugüne kadar Trendyol ürünleri metinsel kategori tahminiyle (V5 + isteğe bağlı dinamik motor)
sınıflandırılıyordu; doğrulanmış kaynak kimliği kullanılmıyordu.

## Karar

1. **Yeni karar verici yok.** Mevcut `parent_apply` işi (0161) genelleştirildi: `parents --by-source-id`. Aynı korumalar
   geçerli: yalnız `category_id IS NULL` ürünlere yazar, mevcut değeri (insan, besleme, V5) ASLA ezmez, eski değerle
   koşullu yazar, WAL geri basıncı, kontrol noktası, `search_outbox`, geri alma (`parents-undo --by-source-id`).
2. **Kaynak ve ManiCepte kategorisi ayrı kalır.** Kaynak kimliği yalnızca snapshot ve eşleme tablolarında durur; ürüne
   yalnız `category_id` yazılır. Köken `product_classification.detail` içindedir:
   `source_id_<kimlik>_m<eşleme sürümü>_<leaf|ancestor>` (`detail` kısıtı `^[a-z0-9_]{2,60}$`), kural sürümü **51**
   (V5 = 11, dinamik = 12, kaynak üst = 50).
3. **Yalnız kullanılabilir düğüme yazılır** (`classify/source_id.py`): mevcut 158 düğümden biri (`exact_name`) ya da
   etkin `classifier_scope` (mode `apply`) altındaki Trendyol'dan oluşturulmuş düğüm. Yaprak kullanılamazsa en derin
   kullanılabilir ata (en az derinlik 2). Kapalı dallara (0153 §5) hiçbir ürün yazılmaz.
4. **Eşleşmeyen/belirsiz/çelişkili durumlar sayılır ve YAZILMAZ:** `no_source_id` (liste kartı, snapshot yok),
   `unmapped` (kimlik ağda yok, şüpheli, emekli ya da eşleme onaylı değil), `closed`, `root_only`. Kategorili
   üründe kanıt yalnız RAPORLANIR (`same`, `existing_deeper`, `existing_coarser`, `differs`); hiçbir şey ezilmez.
   Aynı ürünün birden çok snapshot'ı varsa en yenisi kullanılır.
5. **Geriye uyum:** liste kartından gelen eski ürünlerin snapshot'ı yoktur; davranışları değişmez (kimlik kanıtı
   yok). Kimlik kanıtı yalnız `merchant = trendyol` içindir (kimlik uzayları karışmaz; başka mağaza için `ClassifyAborted`).
6. **Performans:** `offer → son snapshot` birleşimi LATERAL ile mevcut `(source, external_id, observed_at DESC)`
   indeksinden okunur; ek indeks/görünüm GEREKMEDİ. 300.000 sentetik ürün + 150.000 snapshot üzerinde 2.000 satırlık
   parti ~12 ms (`product_pkey` + `offer_pkey` + snapshot indeksi; tam geçiş ≈150 parti). Ölçüm yerel ve sentetiktir;
   üretimde gerçek dağılımla yeniden bakılmalıdır.
7. **Zamanlanmış toplama koruması:** `CATALOG_AUTO_COLLECT_ENABLED` sunucuda açık olsa bile zamanlanmış koşu artık
   bu sekmede yönetici "Zamanlanmış toplamayı bu sekmede başlat" demedikçe BAŞLAMAZ (varsayılan kapalı, sayfa
   yenilenince sıfırlanır; `scheduledTickAllowed`). Test ya da elle toplama sırasında sayfayı açık bırakmak toplu
   koşu başlatamaz. Otomatik, gözetimsiz yürütme artık her sekme açılışında bir tıklama ister.

## Ölçümler (kayıtlı veriyle, üretim yazımı yok)

**Eşlemenin yapısı ve anlamı.** 3.867 satır: 3.862 `create`, 5 `exact_name` (Elektronik, Süpermarket, Spor &
Outdoor, Elektronik > Telefon, Elektronik > Giyilebilir Teknoloji). 0 ebeveyn-yol tutarsızlığı; oluşturulan her
düğümün adı Trendyol adıyla aynı (testle sabit). Bu **kimlik eşlemesidir**: Trendyol'un kendi anlamını korur;
mevcut ManiCepte ağacıyla anlamsal denklik kararı DEĞİLDİR (0153 §2). 13 oluşturulmuş kök mevcut dallarla
örtüşür (ör. Giyim ≈ moda, Ayakkabı ≈ moda/ayakkabı, Ev & Mobilya ≈ ev-yasam, Anne & Bebek & Çocuk ≈ anne-bebek,
Kozmetik ≈ saglik-kozmetik, Kitap ≈ kitap-muzik-hobi, Otomobil ≈ oto-bahce). Bir dal açıldığında bu dallar
bölünmüş taksonomi olur: **bir kapsamı açmadan önce insan kararı gerekir** (eşleme `external_category_map`
güncellenerek mevcut düğüme bağlanabilir). Yeni ağaç oluşturulmadı.

**Kullanılabilirlik (kapsam kapalıyken).** 3.361 yapraktan yalnız **18**'i (12 giyilebilir teknoloji, 6 telefon)
kimlikle yazılabilir; **1.235**'i yalnız kök (Elektronik/Süpermarket/Spor) ve **2.108**'i kapalı dalda. Kayıtlı üç
gerçek ürün: telefon (5473) → `elektronik/telefon` (ata); jean (1186) → kapalı dal, yazılmaz; laptop (1583) → yalnız
`elektronik` kökü, yazılmaz. Yani kimlik kanıtı, kapsam açılmadan bilinçli olarak dardır; etkisi dal dal kapsam
açıldıkça artar (0154 koşulları: ≥300 etiket, Wilson ≥0,80 hâlâ kapsam açma kapısıdır).

**Kota ve izin uyumu (değişiklik yok).** Üretim politikası kullanıcı beyanıyla (26 Kasım 2026, belge
incelenmedi) birebir uyumlu: haftada ≤100, ayda ≤400 koşu, koşu başına ≤500 HTTP isteği, `initial_load_exempt = FALSE`,
`permission_basis = declared_extended`. Kod bu değerleri sabitlemez, veritabanı politikasından okur; zamanlanmış
koşu adres tavanı `MAX_SCHEDULED_URLS = 500` koşu istek bütçesiyle aynıdır. Eklenti ek ağ isteği atmaz (denetim);
tek ek davranış, 0286'daki "Ürün Açıklaması" sekmesi tıklamasıdır. Kota artırılmadı.

## Kapsam dışı / sonraki işler

- Mevcut (V5 ya da dinamik) kategorili ürünlerin kimlikle INCELTİLMESİ: bu işte yalnız raporlanır (`differs`
  kaç üründe çatışma olduğunu gösterir). Yazma ayrı karar ve kural sürümü gerektirir.
- Kapsam açma ve 13 kök için anlamsal denklik kararı (insan).
- Marka normalizasyonu, özellik sözlüğü, açıklama işleme, embedding, 26 milyon ürünlük geri doldurma: kapsam dışı.

## Çalıştırma (onaylı, elle)

```
python -m classify parents-report --by-source-id            # YALNIZCA OKUR
python -m classify parents --by-source-id --confirm --merchant trendyol --max-batches 1
python -m classify parents-undo --by-source-id --confirm    # geri alma
```

## Reddedilen

- Kimliği V5 başlık kanıtıyla yarıştırmak (V5 yalnız eski ağın yollarını bilir; oluşturulmuş düğümlerde yanlış
  çatışma üretir).
- Kaynak kimliğini ürüne kopyalamak (kaynak/ManiCepte ayrımı bozulur).
- Ek indeks ya da görünüm (ölçümde gerekmedi).
- Zamanlayıcıyı yalnız sunucu bayrağıyla kapatmak (üretim ortam değişikliği gerektirir; sekme içi onay seçildi).
