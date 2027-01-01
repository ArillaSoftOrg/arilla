# 0398 — Uygulamaya dönüş eylemi lime

**Karar:** `/mobil/giris` sayfasındaki "Uygulamada devam et" düğmesi marka eylemidir (`brand`).
Karar 0376'nın bu sayfa için bıraktığı yeşil istisnası kalkar.

**Gerekçe:** Uygulamadan gelen kullanıcı için bu, giriş akışının birincil adımıdır; bir önceki
"Giriş yap" düğmesi zaten lime.

**Reddedilen:** Diğer doğrulama ve güvenlik onaylarını da lime yapmak; onlar 0376'daki gibi
`accent` kalır.
