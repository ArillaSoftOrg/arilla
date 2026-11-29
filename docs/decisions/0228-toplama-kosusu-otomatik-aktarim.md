# 0228 — Toplama koşusu otomatik aktarımı: kapanan koşu → katalog → vektör

Tarih: 30 Kasım 2026. Durum: kabul edildi (kullanıcı isteği). Kurulum ayrı ve onaylıdır
(`collection-import-timers install --confirm`).

## Bağlam

Yönetici tarayıcısında kapanan Hepsiburada ve Trendyol koşularının kayıtları
`catalog_intake_record`'da bekliyor. Kataloğa girmeleri için aşağıdaki zincir elle çalıştırılıyordu
(0117, 0130, 0220):

1. `feeds collect-merge`;
2. `catalog_build identity`;
3. `catalog_build auto` (ya da build/gate/publish);
4. vektör için ayrı bir iş.

29 Kasım'daki durum:
- HB koşusu #6 (7.476 kayıt) elle aktarıldı.
- Trendyol koşularının 2.299 kaydı birleşmeden kaldı; Trendyol adına 0 ürün vardı.
- Yeni HB ürünlerinin anlamsal vektörü yoktu: 8.099 yayındaki ürünün 2.017'sinde vektör vardı.

`arilla-catalog-auto` (0164) yalnızca AliExpress için kuruluydu. 0220 zincirin zamanlanmasını
"ayrı onay" olarak bırakmıştı.

## Karar

- **Kanal veritabanıdır.**
  - TypeScript, Python'u çağırmaz; yeni kuyruk ya da yeni tüketici servis de yok (CLAUDE.md mimari
    sınırı). Panel koşuyu kapatınca `collection_run.status = 'completed'` zaten yazılıyor.
  - `arilla-collection-import.timer` **iki dakikada bir** bu durumu okur: kapandıktan en geç ~2 dk
    sonra aktarım başlar.
  - Bekleyen iş yoksa `ExecCondition` (`collection-import-guard`) tek bir salt okunur sorguyla
    atlar ve konteyner başlamaz.
- **Sıra:** `python -m feeds auto-import` mevcut komutları alt süreç olarak çağırır. Her komut kendi
  `job_run` kaydını, kilidini ve frenlerini korur; yeni bir yazım yolu eklenmez.
  1. Kapanmış ama birleşmemiş her koşu için `feeds collect-merge --run N` (idempotent; fiyat
     sıçraması incelemeye ayrılır).
  2. Birleşen her mağaza için:
     - `catalog_build identity`;
     - `catalog_build auto --confirm`: TRY, `--allow-foreign` **yok**, kaynağın tazelik sınırı geçerli.
  3. Yayındaki ve vektörü olmayan ürünler için `enrich.products --model bge-m3-5617a9f6
     --ids-file`:
     - tur başına en çok 5.000 ürün, parti 4 (16 metin 2,3 sn ölçüldü; canlı sorgu embedding sınırı 1,5 sn);
     - 0186 kanarya kapısı uygulanır, kullanım `api_usage`'a yazılır;
     - yeni satırlar kısmi HNSW indeksine girer, anlamsal arama ürünü hemen görür.
- **Vektör servisi:** üretimdeki sorgu servisi `embed-query` (TEI, aynı BGE-M3) paylaşılır
  (kullanıcı kararı). Ayrı servis yok; küçük partiler canlı sorgu gecikmesini sınırlı tutar.
  `enrich.products` artık uzak (`remote_http`) modeli de yazabiliyor.
- **Yarım kalan iş ve alarm:**
  - Yayın başka iş yüzünden atlanırsa (kilit 4, WAL 3) mağaza `publish_pending` olarak bu işin
    `job_run.detail`'ine yazılır ve sonraki tur yeniden dener.
  - Birleştirme ya da yayın hatası çıkış 1 olur ve alarm üretir; aynı hata her turda tekrarlanmaz.
  - Vektör hatası alarm üretmez (anlamsal arama metin aramasına düşer). İş `partial` kalır ve mağaza
    30 dk geri çekilir.
- **Kapsam:** `AUTO_IMPORT_SOURCES` (varsayılan `hepsiburada,trendyol`).
  `AUTO_IMPORT_EMBED_MODEL=""` vektör adımını kapatır.

## Gerekçe

- En kısa yol mevcut, testli komutları sıraya koymaktır. Her adımın idempotans ve fren davranışı
  zaten üretimde denenmiş.
- İki dakikalık okuma, kuyruk + tüketici servisle aynı kullanıcı deneyimini verir ve yeni bir
  dağıtım yüzeyi açmaz.

## Reddedilen alternatifler

| Alternatif | Neden |
|---|---|
| Panel koşu kapanınca Redis kuyruğuna iş bırakır, yeni Python tüketicisi | Yeni uzun ömürlü servis ve compose değişikliği (compose depoda yok); aynı gecikme 2 dk okumayla elde ediliyor |
| `catalog-auto` zamanlayıcısına HB/Trendyol eklemek | Günde iki kez: kapanan koşu 12 saate kadar bekler; AliExpress hattının 2 saatlik bütçesini paylaşır |
| Ayrı belge gömme servisi | Kullanıcı paylaşımlı servisi seçti; ~4 GB RAM ek yük. Canlı gecikme sorun olursa ayrılır |
| Vektörü `vector_import` (dosya kontrol noktası) ile almak | Toplu ilk yükleme içindir; artımlı, durumunu veritabanında tutan `enrich.products` daha uygun |

## Sınırlar ve izleme

- Ürün kimliği barkoddan gelir (0220). Liste sayfasında barkod olmadığı için `identity` HB `/ara`
  koşularında çoğu zaman 0 yazar; bu beklenen durumdur.
- Canlı sorgu servisinin paylaşılması **[ölçülecek]**: ilk vektör turunda `semantic_serving.embedMs`
  ve ana sayfa p95 izlenir. Bozulursa `AUTO_IMPORT_EMBED_MODEL=""` ya da ayrı servis.
- Geri alma: `collection-import-timers disable`. Yayınlanan ürünler normal yayın kurallarıyla
  kalır, gerekirse `catalog_build unpublish`.
