# Altyapı bulguları (Trendler görevinin kapsamı dışı)

Bu dosya Trendler çalışmasında VPS salt okunur ön kontrolünde görülen, Trendler kapsamında DEĞİŞTİRİLMEYEN
bulguları kaydeder. Her biri ayrı işle ele alınır.

## 2026-12-18

1. **`restore-test.json` 47 gün eski.** `state/restore-test.json`: `ok=true`, `finished_at=2026-11-01T03:50:05Z`
   (`backup_label=null`), oysa `arilla-restore-test.service` en son 2026-12-06'da `success` görünüyor
   (zamanlayıcı bir sonraki: 2027-01-03). Dosya güncellenmiyor ya da servis bir şey yazmadan başarılı çıkıyor;
   geri yükleme sağlığı göstergesine güvenilemez. İnceleme: `pg-restore-test` yazma yolu ve `OnFailure`/izleme.
2. **`arilla-feeds-daily.service` (AliExpress günlük fiyat tazeleme) başarısız**, `exit-code 1`,
   2026-12-18 10:02 UTC. Nedeni okunamadı (günlük için root/`systemd-journal` gerekir).
3. **`arilla-head-pool.service` (baş isim aday havuzu, karar 0236) başarısız**, `exit-code 1`,
   2026-12-18 04:30 UTC. Nedeni okunamadı.
4. **Disk kapasitesi:** DB 168,5 GiB, kök disk 386 GiB (%59 dolu, 159 GiB boş). Tam yedek geri yükleme doğrulaması
   (`pg-staging-verify`, eşik `2 × DB + 2 GiB`) bu VPS'te yapılamıyor; ek kapasite ya da ayrı bir doğrulama
   hedefi ayrıca karara bağlanmalı.
5. **Eski migrate imajları:** VPS'te `arilla-migrate:<none>` etiketsiz 6 imaj (349 MB) birikmiş; temizlik adayı.
6. **`restore-test` ve doğrulama betiği:** `pg-staging-verify` sürümü `--trend-audit` içermiyor (beklenen; aday
   betik ayrı yoldan çalıştırılır).
