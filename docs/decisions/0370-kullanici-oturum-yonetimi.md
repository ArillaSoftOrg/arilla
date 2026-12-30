# 0370 — Kullanıcının oturum ve cihaz yönetimi

**Tarih:** 30 Aralık 2026
**Durum:** Kabul edildi. 0361'in oturum sürelerini değiştirmez.

## Karar

1. `/hesap/oturumlar` geçerli oturumları listeler: mevcut oturum, tarayıcı ailesi, cihaz sınıfı (mobil
   uygulama ayrıca adlandırılır), giriş ve son etkinlik zamanı. IP, ülke, ham user agent, oturum kimliği
   ve token gösterilmez. Yeni kişisel veri toplanmaz.
2. İşlemler: tek bir başka oturumu, mevcut dışındaki hepsini ya da bu cihaz dahil hepsini sonlandırmak.
3. İstemci bir oturumu yalnız kullanıcıya bağlı HMAC `ref` ile gösterir; sunucu onu yalnız oturum
   sahibinin satırlarında arar. Başka hesabın oturumuna çözülemez.
4. **Yeniden doğrulama:** son 1 saatte giriş (`isFreshAuth`) yeter. Değilse şifresi olan hesap mevcut
   şifresini girer (şifre değiştirmeyle ortak sınır: 15 dakikada 5); şifresiz hesap ve personel yeniden
   giriş yapar. "Tüm cihazlardan çıkış" (0050) da artık buna tabidir.
5. Her kapatma `auth_event` `session_revoked` yazar. Personelin kendi kapatması ayrıca denetim kaydıdır
   (`sessions.revoke_own`, `sessions.revoke_all`).

6. **Devir taze giriş kazandırmaz.** Mobil giriş devri (0345) web oturumundan yeni oturum açar.
   `session.authenticated_at` (0165) gerçek doğrulama anını kaynak oturumdan devralır; taze giriş ve
   yönetim penceresi bu andan sayılır. Kaynak oturum kapatılmışsa devir kodu işlemez. Böyle olmasaydı
   eski bir çerez, devirle aldığı token'ı çereze koyarak yeniden doğrulamayı (yönetimde de) atlardı.
7. Lansman kapısı kapalıyken de yeniden giriş `/hesap/oturumlar`'a döner. Dönüşte hiçbir işlem
   kendiliğinden yapılmaz.

## Bilinen sınırlar

- Yeniden giriş yeni bir oturum açar; bu cihazın eski oturumu süresi dolana ya da kapatılana dek listede kalır.
- Google / Apple tarayıcıda açıksa yeniden giriş şifre sormayabilir; açık bırakılmış cihaza karşı koruma sınırlıdır.
- Mobil uygulamada bu ekran yoktur; mobil oturumlar webden kapatılabilir.
- Geçerli bir web çerezi, devirle yeni ömürlü bir uygulama oturumu açabilir (0345). Bu oturum listede
  görünür ve kapatılabilir, ama tek oturumu kapatmak ondan önce türetilmiş olanı kapatmaz.

## Reddedilen alternatifler

- Oturum satır kimliğini forma koymak: kimlik sayfaya sızar.
- Her işlemde şifre istemek: Google, Apple ve telefonla açılan hesapların şifresi yok.
- Ayrı cihaz tablosu ya da konum gösterimi: yeni veri toplar (0049).
