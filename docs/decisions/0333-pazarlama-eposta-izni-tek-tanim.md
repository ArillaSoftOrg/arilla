# 0333: Pazarlama e-postası izni tek tanım ve hesapta anahtar

## Karar

- `marketing_email` kapsamı tek yerde durur (`packages/core/src/consent/marketing-email-copy.ts`):
  "ürün güncellemeleri, yeni özellikler, kampanya ve fırsatlar". Kayıt kutusu, karşılama adımı,
  `/hesap/gizlilik`, kampanya altbilgisi ve abonelik iptali sayfası bunu kullanır.
- `/hesap/gizlilik`'e izni açıp kapatan anahtar eklendi (`account_settings`, `account-email-v1`).
  Kampanya altbilgisindeki hesap bağlantısı bu sayfaya gider.
- Metin sürümleri `signup-email-v2` ve `onboarding-v2`.
- "Haftalık özet" ifadesi kaldırıldı: böyle bir e-posta yok.

## Gerekçe

Kullanıcı izni hesabından geri alamıyordu ve üç yüzey üç farklı kapsam söylüyordu.

## Notlar

Eski sürümle verilmiş izinler geçerli sayılmaya devam eder. İYS ve hukuk onayı hâlâ yok.
`MARKETING_EMAIL_ENABLED` 2026-12-27'de ürün sahibinin açık onayıyla üretimde açıldı.

## Reddedilen alternatif

Yalnızca iptal bağlantısına güvenmek: hiç kampanya almamış kullanıcının geri alma yolu olmaz.
