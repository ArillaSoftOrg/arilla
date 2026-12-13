# 0302 — Mobil sohbet çubuğu

## Karar

640 px altında sohbet üst çubuğu: menü, ManiCepte logosu, Paylaş, büyüteç (Yeni arama), "Kütüphane ⌄", profil.

- Büyüteç, eski "+" ile aynı bağlantıdır (`/`): mevcut sohbet silinmez, yeni arama ana sayfadan başlar. Masaüstünde "+" kalır.
- Kütüphane resim simgesi kaldırıldı; yazı + küçük ok. 370 px altında yazı ekran okuyucuya kalır, çerçeveli ok dairesi görünür. Panelin tasarımı değişmedi.
- Paylaş mevcut `CHAT_SHARE_ENABLED` kapısıyla gelir; çubuk yalnız yerleşimi düzenler.
- Çubuk 56 px, daireler 34 px görsel (dokunma alanı 44 px, ::after), profil 32 px, kenarlıklar `--line`, alt çizgi yok.
- Logo yazısı 18 px (320 px altında 16 px), orantı korunur.

Masaüstü çubuğu (≥ 640 px), backend ve diğer sohbet bileşenleri değişmedi. Yeni bayrak, migration, bağımlılık yok; geri alma revert ile.

## Reddedilen

- Kütüphane için yeni bir simge: kullanıcı isteği yazı + ok.
- 320 px'te yazıyı sığdırmak için logoyu gizlemek: marka kimliği korunur, bunun yerine yazı ok dairesine iner.
