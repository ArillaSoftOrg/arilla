# 0237 — Yumuşak terimler: kullanım amacı zorunlu metin değildir

**Tarih:** 3 Aralık 2026
**Durum:** Kabul edildi (arama geliştirme planı F-3, kullanıcı onayı). Bayrak `SEARCH_SOFT_TERMS`
varsayılan kapalı; açma, prod ölçümünden sonra ayrı adım.
**İlişkili:** 0029 (metin kapısı slotları), 0170 (ürün türü), 0176 (bağlaç kelimeleri), 0214 (baş isim
sırası), 0236 (baş isim havuzu), plan F-1 (benchmark).

## Bağlam

F-1 taban çizgisi (prod, `e4ab952d`, 1 Ara): `use_case` sınıfı en zayıf sınıflardan biri. Ana sayfada
P@10 58,7, sızıntı %25,3, p95 15,4 sn; sohbette %6,7 zaman aşımı.

Kök neden: "günlük", "kullanım", "okul", "ev" gibi kelimeler zorunlu slot oluyor.
- Başlıkta nadiren geçtikleri için sorgu gevşetme merdivenine düşüyor ("okul için laptop" →
  `head_only`, 5 sn).
- Bağlamsız eş anlamlıları yanlış ürün getiriyor: "günlük" = "casual" → "Casual Men Laptop Bag";
  "günlük kullanım laptop" ilk 10'da 8 laptop çantası.

## Karar

- `parseQueryText` onaylı, dar bir kelime listesini (`soft-terms.ts`) zorunlu metinden çıkarır ve
  `QueryObject.soft_terms` alanında taşır. Güven oranına bağlaç gibi sayılmaz.
- Yalnızca sorguda bilinen bir ürün türü (`headTypeToken`) varsa. Tür yoksa ("günlük", "hediye",
  "günlük lens") hiçbir şey yumuşamaz.
- İsim tamlaması korunur: kelimeden hemen sonra tamlama ekli baş isim geliyorsa ("okul çantası") ürün
  türüdür, yumuşamaz.
- Sert nitelikler ("kablosuz", "spor", "su geçirmez") listede yok.
- Sorgu önbelleği damgası bayrakla değişir (`5` → `5s`): açma/kapama satırları bir kez yeniden ayrıştırır;
  kapalıyken çıktı ve damga birebir eski.
- `soft_terms` bu adımda sıralamada kullanılmaz (F-3b: puan bonusu ayrı PR).

## Reddedilen alternatifler

- **Sözlükten "günlük = casual" satırını silmek:** yalnız bir belirtiyi kapatır; "okul", "ev" gevşetme
  maliyeti kalır.
- **Yumuşak kelimeyi "bir eksik" slotu yapmak:** aday SQL'i değişir (0236 ile çakışır), gecikme düşmez.
- **IntentV2 `use_case` alanını kullanmak:** her sorguda model yorumu yok; deterministik yol önce.

## Ölçüm

Bkz. PR gövdesi (prod, salt okunur, aynı paket bayrak kapalı/açık).
