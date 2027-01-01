# 0403 — 13+ hizmet, ManiPuan 18+ beyanı ve mobil yapay zekâ izni

Tarih: 2027-01-01

## Karar
- Genel hizmet 13 yaş ve üzerine açıktır; 13–17 yaş veli veya vasi izniyle kullanır. Kimlik, selfie
  ya da başka yaş doğrulaması yapılmaz.
- ManiPuan kazanmak ve ödül kullanmak, ilk katılımda bir kez verilen "18 yaşından büyüğüm" beyanına
  bağlıdır (`user_consent.kind = 'adult_declaration'`). Beyan anından önceki hareket puan üretmez.
- ManiCepte satış ve ödeme almaz; satın alma için yaş kapısı yoktur. "Mağazaya git" 13+ açıktır.
- Mobil uygulamada model çağrısı başlatan her uç, sunucuda kayıtlı güncel izni arar
  (`ai_chat`, sürüm `MOBILE_AI_CONSENT_VERSION`). Cihazdaki yerel işaret kaldırıldı.
- Gemini isteklerine açık güvenlik ayarı eklenir; engellenen istek mevcut hata yoluyla modelsiz
  sonuca düşer.

## Gerekçe
Kullanıcı kararı. Gemini API koşulları 18 yaş altı için kısıtlıdır; kullanıcı Google'dan yazılı izin
aldığını ve kapsamını kendisinin değerlendirdiğini bildirdi. Beyan, veri toplamadan ödül kuralını
uygulanabilir kılar. İzin cihazda tutulunca aynı cihazdaki başka hesaba geçiyor ve sunucuda kanıtı
kalmıyordu.

## Reddedilen alternatifler
- Doğum tarihi ya da kimlik doğrulaması: fazladan kişisel veri.
- Satın alma için 18+ kapısı ya da gelecekteki ödemelere dair koşul: ManiCepte ödeme almıyor.
- Hizmetin tamamını 18+ yapmak: hedef kitle kararıyla çelişir.
