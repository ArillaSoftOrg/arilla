# 0301 — Ürün açıklaması normalizasyonu (ilk sürüm, kaynaktan bağımsız)

**Tarih:** 13 Aralık 2026 · **Durum:** kabul edildi (kod, migration 0148). **Üretime yazım YOK** (yalnız yerel yazma ve
salt okunur üretim raporu); model çağrısı, çeviri, toplama, toplu backfill ve embedding yok.
**İlişkili:** 0286 (snapshot ham açıklama), 0293 (özellik normalizasyonu), 0297 (kimlik).

## Mevcut altyapı (yeniden kullanıldı)
Ham açıklama `source_product_snapshot.description_text/description_hash` (yalnız ekleme; eklenti `descriptionToText`
HTML'i düz metne indirir, 8000 karakter) ve `attributes.values` (birim/sayı ayrıştırma) kullanıldı; paralel servis yok.
Eklenen tek tablo: `source_product_description` (migration 0148; PK `(source, external_id)`).

## Karar
1. **Ham açıklama değişmez ve kopyalanmaz.** Burada yalnız ondan türeyen görünüm tutulur (`raw_hash`, `raw_chars`, temiz metin,
   bloklar, ayıklananlar, olgular, ölçümler, kapsam, tutarlılık). `verification` yalnız `unverified` (CHECK).
2. **Deterministik, kaynaktan bağımsız normalizer** (`descriptions/normalize.py`; model/çeviri yok): HTML'de script/style/yorum
   atılır, varlıklar çözülür, görünmez/sıfır genişlikli/kontrol karakterleri temizlenir; başlık, paragraf, liste, tablo satırı
   (`spec`) ve kısa satır bloğu olarak tür korunur; kaynak yapı işaretlerini taklit edemez.
3. **Gürültü:** ≥4 sözcüklü tekrar eden bloklar ve yalnız mağaza reklamı olan bloklar (kargo, takip, mağaza, WhatsApp, telefon/URL,
   kupon; TR+EN) ayıklanır ve `removed` içinde gerekçesiyle saklanır. Teknik veri (sayı+birim) içeren blok reklam kökenli olsa da
   KORUNUR.
4. **Bilgi kaybı ölçülür:** olgu kümeleri (sayı+birim, olumsuzluk/kısıt, uyumluluk, paket içeriği, malzeme) ham ve temiz metinde
   çıkarılır; fark `lost` olarak saklanır ve `facts_lost` bayrağı düşer. Olumsuzluk ve kullanım kısıtları ayrıca izlenir.
   Normalize metin yalnız kaynak metin parçalarından oluşur (test: her blok ham metinde bulunur; bilgi üretilmez).
5. **Tutarlılık:** açıklama sayıları başlık ve normalize özelliklerle (`attributes`) karşılaştırılır; çelişki
   `conflict` + `conflicts_with_attributes` bayrağı olur, açıklama hiçbir zaman doğrulanmış ürün bilgisi sayılmaz.
6. **Boş/kısmi snapshot önceki geçerli açıklamayı silmez ve ezmez:** boş yeni açıklama (`empty_over_valid`) ya da önceki ham
   uzunluğun yarısından kısa yeni açıklama (`shrunk_over_valid`) atlanır; yalnız `--accept-shrink` (insan onayı) kabul eder.
7. **Köken/sürüm/idempotency/geri alma:** her satırda `snapshot_id`, `raw_hash`, `normalizer_version`; tekrar koşu aynı satırı
   değiştirmez; `undo --normalizer-version N` yalnız o sürümü siler; bağlanamayan (teklif→ürün) kaynak yazılmaz; yazma
   yalnız yerel (`--confirm --local-only`).

## Kayıtlı 31 referans ürün (regresyon kilidi; gelişim kümesi)
21 açıklamalı, 10 boş (uydurulmadı). Karakter 24.024 → 23.803 (%0,9), token 3.400 → 3.400; ayıklanan tekrar 0, mağaza reklamı 0
(bu 31 açıklama temiz; gürültü sentetik girdilerle sınanır). Olgu: 111/111 korundu, kayıp 0. Dil: 20 TR, 1 karışık. Tutarlılık:
5 özelliklerle tutarlı, 3 çelişkili (Altus 600 vs 1000 devir ve ölçüler, General Mobile 6,51 vs 6,6 inç, MSI işlemci GHz
tanımı), 23 doğrulanamadı.

## Reddedilen alternatifler
- Ham açıklamayı yeniden yazmak/kopyalamak: ham veri kaybolur, depolama ikilenir.
- Modelle özetleme/çeviri: ücretli, doğrulanamaz, "kaynakta olmayan bilgi üretme" yasağına aykırı risk.
- Açıklamayı özelliklere otomatik yazmak: çelişkili açıklama doğrulanmış bilgi gibi görünürdü.
