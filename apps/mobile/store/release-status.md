# Mağaza yayını: durum (App Store ve Google Play)

Genel adımlar `CHECKLIST.md`'de; sonraki sürüm işleri `docs/mobile-parity.md`'de. ManiPuan, ligler,
ödüller ve tarayıcı eklentisi ertelenmiştir. Hukuk metinleri şimdilik değiştirilmiyor.

Son güncelleme: 2 Ocak 2027 (Apple ile giriş engeli kapandı).

## 1. Tamamlanan

- Fiyat geçmişi: mobil API üretimde; mobil grafik `main`'de (iOS simülatörü ve Android emülatöründe,
  büyük yazıyla denendi; yerel test verisi).
- Yazma alanı notu kaldırıldı (web giriş yapılmış sohbet sayfasında canlıda doğrulandı).
- Boş kayıt metni web ve mobilde ortak (web yerelde kayıtsız test kullanıcısıyla doğrulandı).
- `https://manicepte.com/hesap-silme`, `/destek`, `/gizlilik` açılıyor.
- iOS: imzalı yayın derlemesi alındı ve iPhone'a kuruldu. iPad desteği kapalı
  (`supportsTablet: false`); 13" iPad ekran görüntüsü gerekmez.
- Android: hedef API 36 (debug paketinde doğrulandı).
- Tanıtım üç adıma indi, sahte izin penceresi yok (#848, #851); örnek mağazalar "Mağaza A, B, C"
  ve "Temsili fiyat karşılaştırması" notu var.
- ManiPuan, lig ve ödüller uygulamada görünmüyor (#849); altyapı ve kayıtlar duruyor.
- **Apple ile giriş** (2 Ocak 2027): web ve fiziksel iPhone'da aynı Apple hesabıyla giriş yapıldı,
  web'de kaydedilen ürün iPhone'da göründü. Salt okunur kontrol: tek hesap, tek Apple kimliği, son
  24 saatte yeni hesap yok. Neden ve kayıt 5. bölümde.
- Kartlarda favori kalbi: web (#838, #839, #840, #841) ve mobil (#842). Sunucu ucu `GET library/ids`
  uygulamadan önce dağıtılır. Kalp durumu okunamazsa boş kalp "kayıtlı değil" anlamına gelmez; basınca
  önce durum okunur, okunamazsa hiçbir şey yazılmaz. Mantık birim testli (`saved-store.test.mjs`);
  **cihazda denenmedi**.

## 2. Doğrulama bekleyen

- [ ] Apple ile açılmış bir hesabın uygulamadan silinmesi ve Apple yetkisinin geri çekilmesi (App
      Store bunu ister). Gerçek hesapla değil, ayrı bir test Apple hesabıyla denenmeli.
- [ ] iPhone el testleri (`IOS-TEST.md`): e-posta ve Google girişi, hesap silme, kamera, galeri,
      mikrofon, titreşim, mağazaya geçiş.
- [ ] Favori kalbi (iPhone ve Android): kart ve ürün sayfasında kaydet/kaldır, misafirde giriş ekranı,
      Kütüphane ile eşitlik, çıkış-girişte başka hesabın kalbi görünmemesi, uçak kipinde basış,
      en büyük yazı, VoiceOver ve TalkBack.
- [ ] iPhone'da grafik: dokunma ile kaydırma çakışması, VoiceOver, en büyük yazı.
- [ ] iPad'de uyumluluk kipinde açılma ve kullanım.
- [ ] Cihazda gerçek sohbet (ayrı onayla; model çağrısı ücretlidir).
- [ ] Android: güncel `main`'den yayın derlemesi, fiziksel cihaz, TalkBack.
- [ ] Üretimde lig bayrakları (`LEAGUE_ENABLED`, `LEAGUE_USERS`): uygulama lig kartını gizler
      (#849), ama sunucuda açıksa kayıtlar oluşur; gizlilik beyanı buna göre doldurulur.

## 3. Yayın engeli (öncelik sırasıyla)

Sıra bağımlılığa ve bekleme süresine göredir: üsttekiler diğerlerini açar ya da en uzun sürer.

1. - [ ] **Yayıncı kararı** (hesap sahibi): kişisel mi şirket hesabı mı. Satıcı adı, iki mağaza
         kaydı ve Play'in test şartı buna bağlı. Bugünkü iOS derlemesi kişisel bir ekiple imzalanıyor.
2. - [ ] **Mağaza kayıtları** (hesap sahibi): App Store Connect ve Play Console. Play hesabı kişisel
         ve 13 Kasım 2023 sonrasıysa en az 12 testçiyle 14 gün kesintisiz kapalı test gerekir.
3. - [ ] **Yasal bilgiler** (hesap sahibi): unvan ve adres (`legal-identity.ts` boş), gizlilik
         metninin mobil bölümü ve hukuk onayı, yapay zekâ sağlayıcılarıyla aktarım sözleşmelerinin
         yazılı durumu, ürün görselleri ve mağaza verisi kullanım izinleri. Hukuk metinleri
         "şimdilik değiştirilmiyor" kararı bu madde için yeniden verilmeli.
4. - [ ] **Demo hesap ve inceleme notu** (`review-account.md`, `review-notes.md`); parola yalnız
         mağaza panellerine girilir.
5. - [ ] **Beyanlar**: gizlilik beyanları ve yaş derecesi (App Store), Data Safety, içerik
         derecelendirme ve yapay zekâ içeriği beyanı (Play).
6. - [ ] **Görseller**: iki mağaza için ekran görüntüleri (`screenshots.md`), Play özellik görseli
         1024×500.
7. - [ ] **Android imzalı AAB**: yükleme anahtarını hesap sahibi üretip saklar (`upload-key.md`).

## 4. Hesap sahibinin yapacakları (hesap, şirket, yasal)

- [ ] Yayıncı kararı: kişisel mi şirket hesabı mı. Mağazada görünecek satıcı adı buna bağlıdır;
      bugünkü iOS derlemesi kişisel bir ekiple imzalanıyor.
- [ ] Yasal unvan ve adres (`legal-identity.ts` boş).
- [ ] Gizlilik metninin mobil bölümü ve hukuk onayı.
- [ ] Yapay zekâ sağlayıcılarıyla aktarım sözleşmelerinin yazılı durumu.
- [ ] Ürün görselleri ve mağaza verisi kullanım izinleri.
- [ ] App Store Connect kaydı, gizlilik beyanları, yaş derecesi anketi.
- [ ] Play Console kaydı. Hesap kişisel ve 13 Kasım 2023 sonrasıysa en az 12 testçiyle 14 gün
      kesintisiz kapalı test.
- [ ] Data Safety formu, içerik derecelendirme anketi, yapay zekâ içeriği beyanı.
- [ ] Android yükleme anahtarını üretip saklamak.
- [ ] Demo hesabı açmak (parola yalnız mağaza panellerine girilir).

## 5. Apple ile giriş: neden ve kayıt

Mobil uç, web ile aynı dört değişkene ek olarak `APPLE_NATIVE_CLIENT_ID` ister; yalnız o eksik
olduğu için `503` dönüyordu. 2 Ocak 2027'de sunucudaki ortam dosyasına
`APPLE_NATIVE_CLIENT_ID=com.manicepte.app` eklendi (öncesinde Team ID, Key ID ve Web Client ID
eşleşmesi doğrulandı, dosya yedeklendi, anahtarlar değişmedi). Değer bir sonraki dağıtımla yüklendi;
geçersiz belirteçle `POST /api/mobile/v1/auth/apple` artık `401` dönüyor. Web Apple ve Google
yönlendirmeleri çalışıyor. **Geri alma:** eklenen satırı kaldırıp `web`'i yeniden yaratmak.

## Yayın engeli olmayan açık iş

- #803 (ürün fiyatı satın alınabilir teklifin fiyatı; migration 0179): sunucu ön kontrolü ve onay
  bekliyor.
