# 0225 — Negatif eşleşme: ürün türü × aksesuar sınıfı ilişkisi, sürümlü kural seti

**Tarih:** 29 Kasım 2026 · **Durum:** kabul edildi · **İlgili:** 0170, 0171, 0197, 0208, 0142
· **Bayrak:** `SEARCH_RULES_MODE` = `off` (varsayılan) | `shadow` | `on`

## Sorun

Aksesuar koruması (0170, 0197) tek, global, koda gömülü kelime listelerinden oluşur (TypeScript'te 5 ayrı
liste, Python sınıflandırıcıda 6.). Ölçülen hatalar (main, saf fonksiyonlar):

- **Yanlış istisna:** `queryWantsAccessory` alt-dize arar. "filtresi yıkanabilir süpürge", "fırçasız matkap",
  "brushless drill", "standlı ayna", "lensli kamera", "kılıflı telefon" ve **"kılıf olmayan telefon"**
  korumayı tamamen kapatır (olumsuzluk tersine çalışır).
- **İlişki yok:** "Toz Torbası … Uyumlu", "Süpürge Hortumu", "Power Bank Battery Box Case DIY", "Perfume
  Sample Vial", "Koltuk Örtüsü", "Mobilya Yedek Ayak" iki korumadan da geçer. Bu kelimeler global yasak
  olamaz: "masa örtüsü", "su şişesi", "çanta" başka türlerde ana üründür.
- **Almanca yok:** "Handyhülle", "Staubsaugerbeutel", "Panzerglas", "ohne".
- **Yollar tutarsız:** "iPhone 15 Kılıf" metin yolunda aksesuar, anlamsal yolda (`looksLikeAccessory`
  yalnız İngilizce, katlamasız) ana ürün.
- Kural sürümü, etkin/pasif, geri alma ve kural başına ölçüm yok.

## Karar

1. **Model:** kurallar kelime değil ilişkidir. Az sayıda **evrensel aksesuar sınıfı** (kılıf, ekran
   koruyucu, kablo, şarj aleti, adaptör, filtre, hortum, toz torbası, yedek parça, pil kutusu, numune, boş
   kap, örtü, yedek ayak…) dil başına yüzeyleriyle (tr/en/de) bir kez tanımlanır. **Ürün türleri** (0170
   `product-type.ts` türleri) sınıflara bağlanır. Global kural = her türde aksesuar olan sınıf (kılıf, ekran
   koruyucu, kablo, şarj aleti, adaptör, yedek parça).
2. **Davranışlar:**
   - `soft_penalty` (varsayılan): 0197 sıra kademesi; ürün elenmez.
   - `conditional_exclude`: gate'ten geçen **ana ürün sayısı ≥ k** ise elenir, değilse kademe.
   - `hard_exclude`: yalnız açık olumsuzlukta ("kılıf olmayan", "without case", "ohne Hülle") ya da ölçülerek
     onaylanmış kuralda; anlamsal-yalnız adaylar için bugünkü gibi red.
3. **Bağlamsal istisna (sorgu planı, `QueryRulePlan`):** sınıf yüzeyi baş isim konumundaysa ya da açık işaretle
   ("yedek", "uyumlu", "için", "replacement", "for", "Ersatz", "für") geçiyorsa sınıf **istenmiştir** (koruma o
   sınıf için kapanır). `-lı/-li/-lu/-lü/-sız/-siz/-suz/-süz` ekli ya da iyelik ekli ve ardından baş tür gelen söz,
   "with X", "mit X" **özelliktir** (koruma açık). Olumsuzluk ("X olmayan / hariç / değil", "without/no X",
   "ohne/kein X") sınıfı **dışlar**, asla "istiyor" sayılmaz. Öncelik: olumsuzluk > açık söz > doğrulanmış
   IntentV2 rolü (0197) > varsayılan.
4. **Tek sınıflandırıcı:** aynı derlenmiş kural setinden SQL deseni (metin, bulanık, fallback) ve TS yüklemi
   (anlamsal-yalnız, hybrid, gölge) üretilir.
5. **Sürümleme:** kurallar taslak satırlarda düzenlenir (iyimser kilit). Yayın tek işlemde doğrular, derler,
   `search_rule_set` sürümü olarak saklar ve etkinleştirir; geri alma önceki sürümü etkinleştirmektir. İstek yolu
   yalnız etkin derlenmiş anlık görüntüyü okur; DB'de etkin sürüm yoksa ya da okunamazsa koddaki yerleşik set
   kullanılır (arama asla düşmez). Süreç önbelleği sürüm anahtarlıdır, en geç 30 sn'de tazelenir. Kurallar
   `query_resolution`'a gömülmez; yayın onu silmez.
6. **Ölçek:** kural adayları katalogdan Python toplu işiyle önerilir (`search_rule_candidate`: uyumluluk işareti
   kaldıracı, fiyat oranı, destek); insan yalnız ilişkiyi kabul/ret eder. Ürün başına rol toplu işle
   `product_search_role`'e yazılır (yalnız rol > 0; yokluk = ana ürün). Python okur/yazar, TypeScript okur;
   birbirini çağırmaz (CLAUDE.md sınırı). İstek yolunda model çağrısı yoktur.
7. **Gözlem:** kural başına günlük sayaç (`search_rule_day`: yol, sonuç, sayı); sorgu metni saklanmaz.

## 0197 ile ilişki

0197 "kategoriye/cihaza özel kelime listesi"ni reddetmişti; gerekçesi elle yazılan cihaz listelerinin
ölçeklenmemesiydi. Bu karar o reddi **günceller**: cihaz listesi yerine evrensel sınıf + tür ilişkisi +
katalogdan öneri. 0197'nin kademe ilkesi, `accessoryHeadExpr` asıl ad kuralı ve kategori yolunu (moda
"aksesuar" kökü) kullanmama kuralı aynen geçerlidir.

## Aşamalar

1. Bu karar. 2. Değerlendirme seti + metrikler (P@5, P@10, R@10, sızıntı@10, yanlış eleme) + regresyon
senaryoları. 3. Kod içi kural modülü, sorgu planı, tek sınıflandırıcı; `SEARCH_RULES_MODE` arkasında.
4. Migration: kural tabloları, sürüm, aday, ürün rolü, sayaç. 5. Yönetim paneli (`/yonetim/sozluk/kurallar`).
6. Python: kural adayı madenciliği ve ürün rolü toplu işi.

## Reddedilen

- **Global kelime listesini büyütmek:** çapraz tür çakışması ("masa örtüsü", "pencil case").
- **Kategori yolu tabanlı negatif:** yayında ~2,66M kategorisiz ürün; "aksesuar" moda kökü (0197). Yalnız
  doğrulanmış aksesuar yolları ileride yardımcı sinyal olabilir.
- **İstek anında model sınıflandırması:** kural 1. Mevcut IntentV2 rolü girdi olarak kalır.
- **Çarpanla ceza:** 0197 gerekçesi (fiyat ~100 kat aralıklı).
- **Kural kararlarını `query_resolution`'a yazmak:** her yayın tüm önbelleği silerdi.

## Ek (4 Ara 2026): alet/makine parcalari

Gercek katalogda "laptop" aramasi kapali/acik modda ayni cikti (sogutucu stand, vida kapsam disiydi).
Yerlesik sete `machine` turu, `cooler`/`stand`/`screw`/`wheel`/`machine_part` siniflari ve laptop,
supurge, makine kurallari eklendi (hepsi `soft_penalty`, `word` yuzeyleri). "Yerlesik seti taslaga al"
artik bos olmayan taslaga yalniz eksikleri ekler; panelde degistirilen ya da kapatilan satira dokunmaz.
Reddedilen: parcalari global yasakli kelime yapmak ("tekerlekli valiz", "vida makinesi" bozulurdu).
