# 0252 — Sohbette facet daraltma önerisi (`add_attribute`)

**Tarih:** 6 Aralık 2026
**Durum:** Kabul edildi (sohbet asistanı planı rev3, D'nin kalanı). `CHAT_FOLLOWUPS` bayrağı altında.
**İlişkili:** 0246 (takip önerileri), 0129 (facet profili), 0233 (yapılandırılmış aksiyon).

## Karar

- **Yeni aksiyon:** `add_attribute {key, value}`. Niyete yumuşak öznitelik ekler; bu, modelin
  "gürültü engelleme olsun" yamasıyla aynı alandır ve kesin filtre değildir.
  - Anahtar `^[a-z][a-z_]{0,23}$`, değer en çok 40 karakter.
  - Niyette zaten olan anahtar reddedilir (`attribute_set`). Model çağrısı yoktur.
- **Öneri:** niyetin kategori profili (sohbet kapısıyla aynı sözlükten çözülür) içinde dolu
  özniteliğe bakılır: doluluk ≥ 0,6, en az iki değerin payı ≥ %10.
  - Seçilen öznitelik, en büyük değer payı en küçük olandır (tek değerin baskın olduğu öznitelik
    ayırt etmez). Önerilen değer onun en yaygın değeridir.
  - Etiket: "{değer} olanları göster". Uydurma değer yoktur; değerler yalnızca profilden gelir.

## Reddedilen

- **Kesin filtre:** profil örneklemden gelir; doğrulanmamış değer sonuçları boşaltabilir.
