# 0284 — Sohbet gezinmesi, kütüphane sekmeleri, paylaşım kapsamı, Farkları açıkla

## Karar

**Sohbet üst çubuğu** (`HomeHeader` `variant="chat"`) ana sayfa gezinmesiyle bütünleşir; yeni bileşen
ağacı yok, mevcut başlık yeniden düzenlendi.

- Yükseklik 68 px (geniş) / 64 px (dar); sabit (`position: sticky`), gölge yok, yalnız ince alt çizgi.
  Eski kaydırınca küçülen ölçek ve 84 px yükseklik kaldırıldı.
- Sol: menü, marka + Beta, Trendler, Keşfet (yalnız çubuk ≥ 880 px; dar çubukta yan menüden).
  Sağ: Paylaş, Yeni arama, Kütüphane, profil. Büyük dairesel arama düğmesi kalktı.
- Paylaş ve Yeni arama: kapsül, ince `--line-strong` kenarlıklı, simge + etiket (`HeaderPillButton/Link`).
  Yeni arama ana sayfadaki arama kutusuna gider; mevcut sohbeti silmez (sohbet Kütüphane'de durur).
- **Duzen kararı çubuğun ölçülen genişliğine göre** (`data-width`: wide ≥ 880, mid ≥ 640, compact ≥ 440,
  narrow ≥ 360, tiny < 360; `ResizeObserver`), viewport'a göre değil. CSS `container-type` KULLANILMADI:
  `contain: layout` kütüphane alt sayfasının `position: fixed` davranışını bozardı. Ölçüm gelene kadar
  (SSR) aynı eşikler viewport ile uygulanır. compact altında etiketler gizlenir (erişilebilir ad kalır),
  Kütüphane simgeye iner; narrow altında Beta rozeti gizlenir; tiny'de 36 px hedefler. Yönetim paneli
  bağlantısı ve yetkilendirme değişmedi (menü + `utilityLink`).

**Kütüphane paneli** (`LibraryMenu`, karar 0217) iki sekme alır: **Sohbetler** (varsayılan) ve **Ürünler**
(0217'deki ürün vitrini, kategori çipleriyle). Sohbetler: oturum sahibinin kendi sohbetleri, en yeni önce
(`GET /api/sohbetler`, `listChatHistory`; yalnız mevcut `conversation` satırı), başlık araması, keyset
sayfalama, göreli tarih (`Intl.RelativeTimeFormat`, Türkçe), nötr sohbet simgesi, sağ chevron, boş/yükleniyor/
hata durumları, Escape/dış tıklama/odak tuzağı (mevcut), dar ekranda alttan açılan sayfa. **Kategori
filtresi ve temsili görsel sohbetler için YOK**: `conversation` kategori ya da görsel saklamıyor ve uydurulmaz;
kategori çipleri yalnız Ürünler sekmesinde (gerçek ürün kategorilerinden). Model ve yazma yok.

**Paylaşım** (karar 0256 altyapısı aynen; rota `/paylas/sohbet/<anahtar>`, `CHAT_SHARE_ENABLED`, iptal, noindex,
günlük tavan) Paylaş kapsülüne bağlı. Eksik bulunan ve tamamlanan: bağlantı canlıydı, yani sahibin SONRADAN
yazdığı mesajlar açık onay olmadan görünürdü. Migration `0141`: `conversation_share.up_to_seq` (bağlantı
oluşurken sohbetin son `seq`'i; mevcut satırlar bugünkü değerle dolduruldu). Herkese açık okuma bu değerin
ötesini göstermez. Paylaşım kartı kapsamı söyler ("bu sohbetteki N mesaj ve ürün sonuçları, yalnızca
okunabilir"); yeni mesaj varsa "N yeni mesaj paylaşılmıyor" der ve **"Yeni mesajları da ekle"** (açık eylem,
`extendChatShareAction`) ile kapsam genişler. Bağlantı ve anahtar değişmez. Web Share/panoya kopyalama ve
iptal (sunucuda `revoked_at`) önceden vardı.

**Farkları açıkla**: ürün ızgarasının arasına girmez; yanıtın en altında, takip önerilerinden SONRA, ortalanmış
sade metin düğmesi. Takip çipi olmaktan çıktı (0282'nin çip kararını değiştirir). Yalnız ≥ 2 ürün varken.

## Gerekçe

Tek bir çubuk ana sayfayla aynı gezinmeyi verir; çubuk genişliğine bağlı düzen, açık yan panel/dar pencerede
taşmayı önler. Sohbet geçmişi zaten tabloda; yeni veri toplanmadan listelenir. Paylaşımda "bağlantı oluşturma
anındaki mesajlar" sözleşmesi KVKK açısından daha güvenli ve kullanıcının beklentisine uygun.

## Reddedilen

- `container-type` ile çubuk sorguları (kütüphane alt sayfasını bozar).
- Sohbet kategorisi/görseli çıkarmak ya da saklamak (uydurma ya da yeni veri/LLM gerektirir).
- Paylaşımı dondurulmuş kopya yapmak (0256'da reddedildi; kesme noktası yeterli).
- Yeni mesajları otomatik paylaşıma dahil etmek.
