# 0328 — Pilot sohbet özelliklerinin herkese açılması

**Tarih:** 27 Aralık 2026 · **Durum:** kabul edildi

## Karar
Erken erişim bitti; Director (0312), genel rehber (0308), sohbet içi araştırma (0273), danışman (0302)
ve netleştirme v2 (0283) tüm oturumlu kullanıcılara açılır (`*_USERS=*`). `CHAT_DIRECTOR_USERS` ve
`CHAT_GUIDANCE_USERS` artık `*` kabul eder. Boş liste yine kimseye açmaz. 0308 ve 0312'deki
"genel açılış yok" hükmü kalkar. Yayında olan "seni-taniyalim" anketinin hedef kitlesi
`early_access` yerine `authenticated` olur.

Değişmeyenler: günlük ve kullanıcı başına tavanlar, `api_usage` kaydı, hukuk bayrakları. Test kotası
(`CHAT_TEST_QUOTA_USERS`, 0299) `*` kabul etmez. Canlı alışveriş, internet araması, sohbet linki ve
paylaşım bu kararın kapsamında değildir.

## Gerekçe
Tek hesaba açık özellikler diğer kullanıcılara farklı bir ürün gösteriyordu.

## Reddedilen alternatif
Kullanıcı kimliklerini tek tek listeye eklemek: her yeni kayıtta elle güncelleme ister.

## Geri alma
`web.env` yedeğine dönülür ve `web` yeniden oluşturulur.
