# 0231 — Katalog yayın kotası yönetimden (`/yonetim/katalog/yayin`)

**Tarih:** 1 Aralık 2026
**Durum:** Kabul edildi (kod bu kararla birlikte).
**İlişkili:** 0121 (aktarım ile yayın ayrımı), 0164 (otomatik katalog hattı), 0222 (yönetimde ayar
tablosu kalıbı), 0039 (yetki ve denetim).

## Bağlam

`catalog_build auto` her koşuda en fazla `--publish-limit` ürünü `ready` → `published` yapar. Kota
yalnızca systemd biriminde sabitti (300.000). 30 Kasım'da AliExpress fiyat bantları ve hot products
beslemesi yüklenince 7,53 milyon ürün `ready` kaldı; 300 binlik kotayla (günde ~2 koşu) hepsinin
aramaya girmesi ~12-13 gün sürerdi. Kotayı değiştirmek birim dosyasını düzenleyip yeniden kurmayı
gerektiriyordu.

## Karar

- `catalog_publish_setting` tablosu (0126): mağaza başına `publish_limit` (1.000 – 5.000.000, CHECK),
  `updated_by`, `updated_at`. AliExpress 1.000.000 ile doğar.
- Öncelik: **yönetim ayarı > komut satırı (`--publish-limit`) > varsayılan 1.000.000**. Ayar satırı
  yoksa davranış değişmez. Ayar okunamazsa (migration uygulanmamış, geçici hata) koşu durmaz, komut
  satırı değeriyle sürer.
- `/yonetim/katalog/yayin` sayfası (`catalog.write`): mağaza başına kota, son koşu, son koşuda
  yayınlanan ve koşunun kullandığı kotanın kaynağı. Her değişiklik aynı işlemde denetim kaydına
  (`catalog_publish.limit_update`, hedef `merchant`) yalnız önce/sonra sayısıyla yazılır.
- Değişiklik bir sonraki koşuda geçerlidir; çalışan koşu etkilenmez.
- Kota üst sınırdır, hedef değildir: yayın koşunun süre bütçesi (`--max-seconds`), WAL geri basıncı
  ve bekçi durdurmasıyla kotaya varmadan durabilir; kalan ürünler sonraki koşuya kalır. Ölçüm
  (30 Kasım): 300.000 ürün ~430 sn, yani 1.000.000 ≈ 25 dk, 8.400 sn bütçenin içinde.

## Reddedilen alternatifler

- **Yalnızca birimdeki sayıyı yükseltmek:** her değişiklik için sunucuda birim yeniden kurulumu
  gerekir ve yönetici göremez.
- **Ortam değişkeni:** konteyner yeniden başlatma ister, denetim kaydı yoktur.
- **Komut satırının ayarı ezmesi:** zamanlayıcı birimi her zaman `--publish-limit` verdiği için
  yönetim ayarı hiç etkili olmazdı.
