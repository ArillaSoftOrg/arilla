# 0386 — Yönetim panelinde numaralı kullanım raporları

**Karar.** `/yonetim/raporlar` seçilen dönem için (Europe/Istanbul, en çok 366 gün) rapor üretir. Rapor bir
kez yazılır (`admin_report`, yalnız SELECT + INSERT): numara `MC-RPR-YYYY-NNN`, aynı dönemin yeni üretimi yeni
sürüm, saklanan CSV ve SHA-256'sı. PDF, rapor sayfasının tarayıcıdan yazdırılmasıdır. Yetki yalnız yönetici
(`reports.read`, `reports.generate`); üretim ve CSV indirme denetime yazılır.

**Gerekçe.** Sunulacak çıktı için sayıların hangi anda, hangi tanımla alındığı sabit kalmalı. Silinmiş ham
kayıtlar için 0380 arşivi kullanılır; karşılamıyorsa "ölçülemedi" yazılır, sıfır yazılmaz.

**Reddedilen.** Sunucuda PDF üretmek (yeni kütüphane ve font gömme; özet bu yüzden PDF'in değil CSV'nindir).
Aylık otomatik üretim ve GA4 bağlantısı bu sürümde yok.
