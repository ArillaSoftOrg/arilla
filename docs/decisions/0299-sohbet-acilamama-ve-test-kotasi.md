# 0299 — Sohbet açılamayınca sessiz arama yok; test hesabı kotası

**Durum:** Kabul edildi (13 Aralık 2026, kullanıcı görevi).

## Bağlam
Sohbet mesajı sınırı dolunca ana sayfa kullanıcıyı habersiz `/?q=` aramasına gönderiyordu.
Kullanıcı yapay zekâ cevabı aldığını sanıyor, kabul testleri de yanlışlıkla "geçti" sayılıyordu.

## Karar
- Sohbet açılamazsa (sınır, kapalı, oturum, hata) yönlendirme `/?draft=<mesaj>&sohbet=<neden>` olur:
  arama ÇALIŞMAZ, mesaj kutuda kalır, neden yazılır, "Tekrar dene" ve "Klasik aramayla ara" sunulur.
  JS'siz çalışır; sayfa dizinlenmez. Girişsiz ziyaretçinin misafir akışı (`&g=1`) değişmez.
- Test hesabı: `CHAT_TEST_QUOTA_USERS` + `CHAT_TEST_QUOTA_DAILY` (en fazla 200). Yalnız genel sınır
  doluysa devreye girer ve her seferinde günlüğe yazılır. Sayaçlar ortaktır, sıfırlanmaz; genel
  sınırlar ve sağlayıcı maliyet tavanları değişmez.

## Reddedilen
- Genel sınırı yükseltmek ya da sayaç silmek: herkesi etkiler ya da kayıtsız kalır.
- İstemci durumunda (`useActionState`) hata tutmak: JS'siz yol ve sekme kabuğu için ikinci mekanizma ister.
