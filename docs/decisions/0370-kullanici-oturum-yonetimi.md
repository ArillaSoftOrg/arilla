# 0370 — Kullanıcının oturum ve cihaz yönetimi

**Tarih:** 30 Aralık 2026
**Durum:** Öneri (PR onayı bekliyor). 0361'in oturum sürelerini değiştirmez.

## Karar

1. `/hesap/oturumlar` geçerli oturumları listeler: mevcut oturum, tarayıcı ailesi, cihaz sınıfı (mobil
   uygulama ayrıca adlandırılır), giriş ve son etkinlik zamanı. IP, ülke, ham user agent, oturum kimliği
   ve token gösterilmez. Yeni veri toplanmaz; migration yoktur.
2. İşlemler: tek bir başka oturumu, mevcut dışındaki hepsini ya da bu cihaz dahil hepsini sonlandırmak.
3. İstemci bir oturumu yalnız kullanıcıya bağlı HMAC `ref` ile gösterir; sunucu onu yalnız oturum
   sahibinin satırlarında arar. Başka hesabın oturumuna çözülemez.
4. **Yeniden doğrulama:** son 1 saatte giriş (`isFreshAuth`) yeter. Değilse şifresi olan hesap mevcut
   şifresini girer (şifre değiştirmeyle ortak sınır: 15 dakikada 5); şifresiz hesap ve personel yeniden
   giriş yapar. "Tüm cihazlardan çıkış" (0050) da artık buna tabidir.
5. Her kapatma `auth_event` `session_revoked` yazar. Personelin kendi kapatması ayrıca denetim kaydıdır
   (`sessions.revoke_own`, `sessions.revoke_all`).

## Bilinen sınırlar

- Yeniden giriş yeni bir oturum açar; bu cihazın eski oturumu süresi dolana ya da kapatılana dek listede kalır.
- Google / Apple tarayıcıda açıksa yeniden giriş şifre sormayabilir; açık bırakılmış cihaza karşı koruma sınırlıdır.
- Mobil uygulamada bu ekran yoktur; mobil oturumlar webden kapatılabilir.

## Reddedilen alternatifler

- Oturum satır kimliğini forma koymak: kimlik sayfaya sızar.
- Her işlemde şifre istemek: Google, Apple ve telefonla açılan hesapların şifresi yok.
- Ayrı cihaz tablosu ya da konum gösterimi: yeni veri toplar (0049).
