# 0330: Çerez bandının kaldırılması ve kayıtta e-posta kutusu

## Karar (ürün sahibi, 27 Aralık 2026)

- Çerez bandı tamamen kaldırıldı. Tercih yalnızca `/cerez#tercihler` sayfasından verilir
  (alt bilgideki "Çerez Tercihleri"). Zorunlu olmayan kategoriler varsayılan kapalıdır ve
  kayıt olmak çerez rızası sayılmaz.
- Kayıt panellerinde (`/giris`, `/giris/kayit`) işaretli gelen e-posta kutusu ve yasal not
  gösterilir. Seçim yalnızca yeni hesapta `user_consent` (`marketing_email`, `source = sign_in`,
  `signup-email-v1`) olarak yazılır. Kutu görülmediyse hiçbir şey yazılmaz.
- Karşılamadaki bülten adımı kapalı bırakılırsa kayıttaki karar ezilmez.

## Sonuçlar ve risk

- Band olmadığı için ziyaretçilerin çoğu analitik izni vermez: GA4, GTM, Clarity, Umami ve
  `user_activity_event` verisi büyük ölçüde durur.
- İşaretli gelen kutu KVKK açık rızası / ticari elektronik ileti onayı olarak geçerli
  sayılmayabilir. Risk ürün sahibine bildirildi ve karar buna rağmen verildi; hukukçu onayı yok.

## Reddedilen alternatif

İşaretsiz kutu ve bandın yalnızca kayıtsız ziyaretçiye gösterilmesi.
