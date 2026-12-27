# 0329 — Hoş geldin e-postası tüm kayıt yollarında

## Karar

Yeni hesap açan her giriş yolu (e-posta + şifre, Google, Apple, e-posta giriş
bağlantısı) hoş geldin e-postasını gönderir. Gönderim `packages/core` içinde tek
yardımcıdadır, işlem tamamlandıktan sonra çalışır ve hatası girişi bozmaz.
E-postası olmayan hesaba (telefon, doğrulanmamış adres) gönderilmez. Metinden
erken erişim ifadesi çıkarıldı (lansman sonrası). 0151'deki "yalnızca e-posta +
şifre" maddesinin yerine geçer.

## Gerekçe

Google/Apple ile kaydolan kullanıcı hiçbir karşılama almıyordu.

## Reddedilen alternatif

E-postayı `apps/web` geri çağrılarından göndermek: iş kuralı app klasörüne
taşınır ve yeni bir giriş yolu eklendiğinde unutulur.
