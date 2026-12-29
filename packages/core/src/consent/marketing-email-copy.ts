/**
 * Pazarlama e-postası (`marketing_email`) izninin TEK tanımı (karar 0333).
 * Kayıt kutusu, karşılama adımı, `/hesap/gizlilik` anahtarı, kampanya altbilgisi
 * ve abonelik iptali sayfası aynı kapsamı buradan okur. Saf modül: istemci
 * bileşenleri `@arilla/core/marketing-email-copy` ile içe aktarır. Kapsam
 * değişirse izin metni sürümleri de artırılır.
 */
export const MARKETING_EMAIL_PURPOSE =
  "ürün güncellemeleri, yeni özellikler, kampanya ve fırsatlar";

/** `/hesap/gizlilik` anahtarıyla yazılan kaydın metin sürümü. */
export const ACCOUNT_EMAIL_TEXT_VERSION = "account-email-v1";
