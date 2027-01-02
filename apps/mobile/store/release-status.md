# Mağaza yayını: durum (App Store ve Google Play)

Genel adımlar `CHECKLIST.md`'de; sonraki sürüm işleri `docs/mobile-parity.md`'de. ManiPuan, ligler,
ödüller ve tarayıcı eklentisi ertelenmiştir. Hukuk metinleri şimdilik değiştirilmiyor.

Son güncelleme: 2 Ocak 2027 (`main` 420c9bf9).

## 1. Tamamlanan

- Fiyat geçmişi: mobil API üretimde; mobil grafik `main`'de (iOS simülatörü ve Android emülatöründe,
  büyük yazıyla denendi; yerel test verisi).
- Yazma alanı notu kaldırıldı (web giriş yapılmış sohbet sayfasında canlıda doğrulandı).
- Boş kayıt metni web ve mobilde ortak (web yerelde kayıtsız test kullanıcısıyla doğrulandı).
- `https://manicepte.com/hesap-silme`, `/destek`, `/gizlilik` açılıyor.
- iOS: imzalı yayın derlemesi alındı ve iPhone'a kuruldu. iPad desteği kapalı
  (`supportsTablet: false`); 13" iPad ekran görüntüsü gerekmez.
- Android: hedef API 36 (debug paketinde doğrulandı).

## 2. Doğrulama bekleyen

- [ ] iPhone el testleri (`IOS-TEST.md`): e-posta ve Google girişi, hesap silme, kamera, galeri,
      mikrofon, titreşim, favori, mağazaya geçiş.
- [ ] iPhone'da grafik: dokunma ile kaydırma çakışması, VoiceOver, en büyük yazı.
- [ ] iPad'de uyumluluk kipinde açılma ve kullanım.
- [ ] Cihazda gerçek sohbet (ayrı onayla; model çağrısı ücretlidir).
- [ ] Android: güncel `main`'den yayın derlemesi, fiziksel cihaz, TalkBack.
- [ ] Hesabım'daki lig kartı üretimde görünüyor mu. Görünüyorsa ertelenen özellik uygulamada
      açık demektir; gizlenip gizlenmeyeceğine karar verilecek.

## 3. Yayın engeli

### İki mağaza

- [ ] Tanıtımın 4. adımı: `PUSH_READY=false` iken sistem penceresine benzeyen izin penceresi ve
      henüz olmayan bildirim vaadi. Koordinasyon: #848 (Yunus, yanıt bekliyor).
- [ ] ManiPuan ifadeleri: tanıtım, giriş, mağaza açıklaması ve inceleme notu için #849 açık.
      `privacy-declarations.md` satırı, veri toplandığı sürece kalır.
- [ ] Demo hesap ve inceleme notu (`review-account.md`, `review-notes.md`).
- [ ] Ekran görüntüleri (`screenshots.md`).

### App Store

- [ ] **Apple ile giriş üretimde çalışmıyor** (aşağıdaki plan).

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

**Apple Developer (hesap sahibi).**
1. Identifiers → `com.manicepte.app`: "Sign in with Apple" açık olmalı (derleme profilinde var).
2. Aynı ekranda bu App ID, web'in Services ID'sinin bağlı olduğu birincil App ID ile aynı grupta
   olmalı (ya da birincil App ID'nin kendisi olmalı).
3. Keys: sunucudaki anahtarın birincil App ID'si bu grubun birincil App ID'si olmalı.
4. Sunucudaki `APPLE_TEAM_ID`, uygulamayı imzalayan ekiple aynı olmalı. Farklıysa giriş
   başarısız olur ya da aynı kişi için ikinci hesap açılır.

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
