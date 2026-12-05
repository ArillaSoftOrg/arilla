# 0244 — Detay toplama öncesi korumalar

**Tarih:** 5 Aralık 2026 · **Durum:** kabul edildi (kullanıcının onayladığı plan).
**İlişkili:** 0118 §engel (değiştirir), 0221, 0232, 0239.

## Karar

1. Trendyol koşusunda yapısı okunamayan TEK sayfa atlanır (`failed`, `structure_missing`); sayfa yeniden
   denenmez. Art arda 2 ya da koşuda toplam 5 yapısız sayfa engel sayılır: koşu eskisi gibi durur
   (`blocked`). 0118'in "ilk yapısız sayfada durur" kuralı yalnız bu eşikle gevşer. Diğer kaynaklar değişmez.
2. Liste kartının yaprak kategori adı, ürün sayfasından yazılmış tam yolu ezmez.
3. Koşu kapanış raporu kategori yolu, özellik ve barkod doluluğunu sayar.

## Gerekçe

Duran koşunun hiçbir kaydı otomatik aktarılmıyor; yüzlerce ürün sayfalık koşuda tek bozuk sayfa tüm
koşuyu boşa çıkarır. Sonraki liste koşusu ise tam yolu siliyordu.

## Reddedilen

Yapısız sayfayı yeniden denemek; eşiksiz atlamak.

## Kabul edilen risk

Gerçek bir engelde koşu bir sayfa geç durur (en az 30 sn sonra tek ek istek).
