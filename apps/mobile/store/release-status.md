# Mağaza yayını: durum (App Store ve Google Play)

Genel adımlar `CHECKLIST.md`'de; sonraki sürüm işleri `docs/mobile-parity.md`'de. ManiPuan, ligler,
ödüller ve tarayıcı eklentisi ertelenmiştir. Hukuk metinleri şimdilik değiştirilmiyor.

Son güncelleme: 2 Ocak 2027 (favori kalbi zinciri #840, #841 ve #842 ile tamamlandı).

## 1. Tamamlanan

- Fiyat geçmişi: mobil API üretimde; mobil grafik `main`'de (iOS simülatörü ve Android emülatöründe,
  büyük yazıyla denendi; yerel test verisi).
- Yazma alanı notu kaldırıldı (web giriş yapılmış sohbet sayfasında canlıda doğrulandı).
- Boş kayıt metni web ve mobilde ortak (web yerelde kayıtsız test kullanıcısıyla doğrulandı).
- `https://manicepte.com/hesap-silme`, `/destek`, `/gizlilik` açılıyor.
- iOS: imzalı yayın derlemesi alındı ve iPhone'a kuruldu. iPad desteği kapalı
  (`supportsTablet: false`); 13" iPad ekran görüntüsü gerekmez.
- Android: hedef API 36 (debug paketinde doğrulandı).
- Tanıtım üç adıma indi, sahte izin penceresi yok (#848, #851).
- Kartlarda favori kalbi: web (#838, #839, #840, #841) ve mobil (#842). Sunucu ucu `GET library/ids`
  uygulamadan önce dağıtılır. Kalp durumu okunamazsa boş kalp "kayıtlı değil" anlamına gelmez; basınca
  önce durum okunur, okunamazsa hiçbir şey yazılmaz. Mantık birim testli (`saved-store.test.mjs`);
  **cihazda denenmedi**.

## 2. Doğrulama bekleyen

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

## 3. Yayın engeli

### İki mağaza

- [ ] Demo hesap ve inceleme notu (`review-account.md`, `review-notes.md`).
- [ ] Ekran görüntüleri (`screenshots.md`).

### App Store

- [ ] **Apple ile giriş**: `APPLE_NATIVE_CLIENT_ID` üretime eklendi (ekip bildirimi; bu belgedeki
      komutla doğrulanmadı). Geçersiz belirteçle `POST auth/apple` 503 dönmemeli ve iPhone'da giriş ile
      hesap silme denenmeli; bunlar yapılana kadar açık sayılır (aşağıdaki plan).

### Google Play

- [ ] İmzalı AAB (yükleme anahtarı hesap sahibinde, `upload-key.md`).
- [ ] Özellik görseli 1024×500 ve telefon ekran görüntüleri.

## 4. Hesap sahibinin yapacakları (hesap, şirket, yasal)

- [ ] Yayıncı kararı: kişisel mi şirket hesabı mı. Mağazada görünecek satıcı adı buna bağlıdır;
      bugünkü iOS derlemesi kişisel bir ekiple imzalanıyor.
- [ ] Yasal unvan ve adres (`legal-identity.ts` boş).
- [ ] Gizlilik metninin mobil bölümü ve hukuk onayı.
- [ ] Yapay zekâ sağlayıcılarıyla aktarım sözleşmelerinin yazılı durumu.
- [ ] Ürün görselleri ve mağaza verisi kullanım izinleri.
- [ ] Apple Developer: aşağıdaki plandaki adımlar.
- [ ] App Store Connect kaydı, gizlilik beyanları, yaş derecesi anketi.
- [ ] Play Console kaydı. Hesap kişisel ve 13 Kasım 2023 sonrasıysa en az 12 testçiyle 14 gün
      kesintisiz kapalı test.
- [ ] Data Safety formu, içerik derecelendirme anketi, yapay zekâ içeriği beyanı.
- [ ] Android yükleme anahtarını üretip saklamak.
- [ ] Demo hesabı açmak (parola yalnız mağaza panellerine girilir).

## 5. Apple ile giriş: neden ve plan

**Neden.** Mobil uç, web ile aynı dört değişkene (`APPLE_CLIENT_ID`, `APPLE_TEAM_ID`,
`APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`) ek olarak `APPLE_NATIVE_CLIENT_ID` ister. Web girişi Apple'a
yönlendirebildiği için ilk dördü tanımlı; 503 bu son değişkenin eksik olduğunu gösteriyor
(`appleNativeConfigFromEnv`). Google ve e-posta girişleri bu değişkeni okumaz.

**Apple Developer (hesap sahibi).** developer.apple.com/account → Certificates, Identifiers &
Profiles. Bu adımlar yalnız kontrol içindir; bir şey farklıysa kaydetmeden önce not edin.

1. Sağ üstte ekip adını seçin. Aşağıdaki her şey bu ekipte olmalı. Membership details sayfasındaki
   Team ID'yi not edin.
2. Identifiers → liste "App IDs" → `com.manicepte.app` → Capabilities: "Sign in with Apple"
   işaretli mi. Yanındaki Edit/Configure: "Enable as a primary App ID" mi, yoksa "Group with an
   existing primary App ID" mi; gruplandıysa hangi birincil App ID.
3. Identifiers → sağ üstteki süzgeç "Services IDs" → web girişinin Services ID'si → "Sign In with
   Apple" → Configure: "Primary App ID" hangisi. 2. adımdaki `com.manicepte.app`'in kendisi ya da
   bağlı olduğu birincil App ID ile aynı olmalı. Domain `manicepte.com`, Return URL
   `https://manicepte.com/giris/apple/callback` görünmeli.
4. Keys → "Sign in with Apple" yetkili anahtar → View: Key ID ve "Primary App ID". Primary App ID
   3. adımdakiyle aynı olmalı. Anahtar dosyasını indirmeyin, yenisini oluşturmayın, iptal etmeyin.
5. Sunucudaki ekip ve anahtar kimliğiyle karşılaştırın (gizli değil; özel anahtar basılmaz):
   `sudo grep -E '^(APPLE_TEAM_ID|APPLE_KEY_ID|APPLE_CLIENT_ID)=' /opt/arilla/env/web.env`
   Team ID 1. adımdakiyle, Key ID 4. adımdakiyle, `APPLE_CLIENT_ID` 3. adımdaki Services ID ile
   aynı olmalı.
6. Telefon derlemesini imzalayan ekip 1. adımdaki ekiple aynı olmalı (Xcode → Signing &
   Capabilities → Team).

**Sunucu (onay gerekir).** Değer gizli değildir; diğer satırlar ekrana basılmaz.
```bash
F=/opt/arilla/env/web.env
sudo grep -c '^APPLE_NATIVE_CLIENT_ID=' $F                 # yalnız sayı basar: 0 ya da 1
sudo cp -p $F $F.bak-apple
if sudo grep -q '^APPLE_NATIVE_CLIENT_ID=' $F; then
  sudo sed -i 's/^APPLE_NATIVE_CLIENT_ID=.*/APPLE_NATIVE_CLIENT_ID=com.manicepte.app/' $F
else
  echo 'APPLE_NATIVE_CLIENT_ID=com.manicepte.app' | sudo tee -a $F >/dev/null
fi
sudo grep '^APPLE_NATIVE_CLIENT_ID=' $F                    # tek satır görünmeli
```
Yeni değer bir sonraki dağıtımda kendiliğinden yüklenir. Beklenmeyecekse, dağıtım yokken yalnız web
yeniden yaratılır:
`sudo docker compose --env-file /opt/arilla/compose.env -f /opt/arilla/compose.prod.yml up -d --no-deps web`

**Doğrulama.** Geçersiz belirteçle `POST /api/mobile/v1/auth/apple` artık 503 dönmemeli; web Apple ve
Google girişleri yönlendirmeye devam etmeli; e-posta girişi çalışmalı; iPhone'da Apple ile giriş ve
hesap silme denenmeli. **Geri alma:** yedek dosyayı geri koyup `web`'i yeniden yaratmak.

## Yayın engeli olmayan açık iş

- #803 (ürün fiyatı satın alınabilir teklifin fiyatı; migration 0179): sunucu ön kontrolü ve onay
  bekliyor.
