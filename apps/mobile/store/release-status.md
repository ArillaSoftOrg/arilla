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
- [ ] Hesabım'daki lig kartı üretimde görünüyor mu (ertelenen özellik).

## 3. Yayın engeli

### İki mağaza

- [ ] Tanıtımın 4. adımı: `PUSH_READY=false` iken sistem penceresine benzeyen izin penceresi ve
      henüz olmayan bildirim vaadi. Sahibi: Yunus (#824 yorumu, yanıt bekliyor).
- [ ] ManiPuan ifadeleri: tanıtımın yaş cümlesi (`src/lib/age.ts`), `listing-tr.md`,
      `privacy-declarations.md`, `review-notes.md`.
- [ ] Yasal unvan ve adres boş (`legal-identity.ts`).
- [ ] Gizlilik metninin mobil bölümü ve hukuk onayı.
- [ ] Yapay zekâ sağlayıcılarıyla aktarım sözleşmelerinin durumu.
- [ ] Ürün görselleri ve mağaza verisi kullanım izinleri.
- [ ] Demo hesap ve inceleme notu (`review-account.md`, `review-notes.md`).
- [ ] Ekran görüntüleri (`screenshots.md`).

### App Store

- [ ] **Apple ile giriş üretimde çalışmıyor:** `POST /api/mobile/v1/auth/apple` 503 `unavailable`
      dönüyor (2 Ocak 2027). Sunucuda Apple yapılandırması (`APPLE_NATIVE_CLIENT_ID` vb.)
      tamamlanmalı; üretim değişikliği, ayrı onay ister.
- [ ] Apple Developer ekibi ve mağazada görünecek satıcı adı.
- [ ] App Store Connect kaydı, gizlilik beyanları, yaş derecesi anketi.

### Google Play

- [ ] Play Console kaydı. Hesap kişisel ve 13 Kasım 2023 sonrasıysa en az 12 testçiyle 14 gün
      kesintisiz kapalı test.
- [ ] Yükleme anahtarı ve imzalı AAB (`upload-key.md`).
- [ ] Data Safety formu, içerik derecelendirme anketi, yapay zekâ içeriği beyanı.
- [ ] Özellik görseli 1024×500 ve telefon ekran görüntüleri.

## Yayın engeli olmayan açık iş

- #803 (ürün fiyatı satın alınabilir teklifin fiyatı; migration 0179): sunucu ön kontrolü ve onay
  bekliyor.
