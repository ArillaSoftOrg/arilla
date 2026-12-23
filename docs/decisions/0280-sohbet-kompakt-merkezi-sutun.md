# 0280: Sohbet kompakt, merkezi sütun

Karar:

- Sohbet kabuğu (`chrome="chat"`) `Container size="standard"` kullanır: içerik sütunu en çok
  `--content-width-standard` (960px) ve ortalıdır. Mesajlar, ürün kartları, araştırma adımları,
  tablolar, arama sonuçları ve alttaki composer aynı sütunda, aynı sol/sağ kenarda durur.
- Sohbet ürün kartları (`MasonryGrid variant="chat"`, iskelet `resultGrid` ve arama sonuç ızgarası
  sohbet kabuğunda): mobil ve tablet 2 sütun, görünüm genişliği 53rem (848px) ve üstünde 3 sütun;
  sütun boşluğu 14px. Masonry yerleşimi, görsel oranları ve kart eylemleri değişmez.
- Ana sayfa ve Keşfet ızgaraları (`page` / `fluid`) değişmez.
- Dikey ritim: sohbet üst boşluğu 24 → 16px, mesajlar arası 24 → 20px.

Gerekçe: 68rem sütunda dört kart ve 640px'lik composer birbirine hizasız, yayvan görünüyordu.
Yeni genişlik belirteci eklenmedi; 880–960px aralığındaki mevcut `standard` belirteci kullanıldı.

Reddedilen: yeni `--content-width-chat` (900px) belirteci (tasarım sisteminde beş genişlik kasıtlı);
tüm masonry `fluid` varyantını değiştirmek (hesap ve ana sayfa etkilenirdi).
