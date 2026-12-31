# 0383 — Okunan ürün bloğu, görünümden ayrılana kadar kompakta geçmez

**Tarih:** 31 Aralık 2026 · **Durum:** kabul edildi · **Bayrak:** yok (karar 0291 ve 0201 §2'yi tamamlar)
**Kaynak:** issue #746.

**Sorun.** Kullanıcı yeni mesaj gönderince önceki turun ürün ızgarası kompakt olur (karar 0291). Belge
görünüm yüksekliğine kadar kısalırsa tarayıcı `scrollY`'yi sıkıştırır (ölçüm: 1925 -> 936 px, okunan
öğe +185 px kayar); yanıt gelince belge büyür ama konum geri gelmez. Gönderimden sonra, kullanıcı mesajı
sayfaya düşmeden yukarı kaydıran kullanıcı okuduğu yeri kaybeder. Konum telafisi (seçenek 1) tek başına
yetmez: belge kısaldıktan sonra kaydırılacak yer kalmaz; `overflow-anchor` da WebKit yedeği de bunu
düzeltemez.

**Karar.** Kompakt karar sunucuda aynıdır (0291: son kullanıcı mesajından önceki bloklar kompakt).
İstemcide `ChatCompactResults` üç görünümle çalışır (`full`, `hold`, `compact`):

- Sayfa açılırken zaten kompakt olan blok hemen kompakt çizilir (davranış değişmedi).
- Oturum içinde `compact` `false -> true` olduğunda blok kullanıcının görünümündeyse ya da odak bloğun
  içindeyse tam ızgara AYNI DOM düğümleriyle tutulur (yeniden bağlanma, görsel yükleme ya da ağ isteği
  yok). Görünümde olmayan blok hemen kompakt olur (kaydırma konumu tarayıcı çıpasıyla/yedekle korunur).
- Tutulan blok görünümden çıkınca ve kaydırma 150 ms durulunca (odak içeride değilse) kompakta döner.
  Gözlemci (`IntersectionObserver`) yalnız tutulan blok için vardır; kompakta geçince düğümler kalkar,
  kalıcı DOM birikmez.
- Kullanıcının manuel genişletme/küçültme tercihi, odak yönetimi ve `aria-expanded` davranışı (0291)
  değişmez. Kompakta dönen bloğun açılış durumu `false`'tur.
- Sarmalayıcı `display: contents` olduğu için yerleşim değişmez. Kompakt olmayan blokta kompakt önizleme
  verisi (`tiles`) gönderilmez.

**Kapsam dışı.** Karar 0201 §2 (gönderimde alta kayma, yanıtta zorla kaydırmama) ve #741 (ilk açılışta alta
tutma) aynen kalır; `use-chat-scroll.ts` değişmez. Arama, model, sunucu, veritabanı değişmez.

**Reddedilen.** (1) Yalnız konum telafisi: belge kısalınca işe yaramaz. (3) `min-height` ile boşluk
bırakmak: ekranda boş alan. (4) Hiç küçültmemek: 0291'in amacını bozar.
