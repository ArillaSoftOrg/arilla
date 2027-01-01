# Uygulama sesleri

Tüm sesler **sıfırdan sentezlenmiştir** (`apps/mobile/scripts/make-ui-sounds.py`; python + numpy, yalnız geliştirme aracı).
Üçüncü taraf örnek, stok ses ya da başka bir markanın sesi **kullanılmamıştır**: telif/lisans sorunu yoktur, proje
sahibine aittir. Betik deterministiktir; aynı betik aynı dosyaları üretir. Tümü %50 oynatma seviyesinde çalınır.

| Dosya | Kullanım | Süre | Karakter |
|---|---|---|---|
| `ai-done.wav` | Yapay zekâ yanıtı tamamen göründüğünde (bir kez) | 0,42 sn | A · Soft Tok: yumuşak yuvarlak "tok" + sıcak mallet gövdesi |
| `favorite-add.wav` | Favoriye başarıyla eklendiğinde (favoriden çıkarma sessizdir) | 0,24 sn | C · Happy Touch: tok + yükselen üç yumuşak ahşabımsı nota (D5 → F#5 → A5), hafif neşeli, zarif |
| `dictation-start.wav` | **Yalnız iOS** dikte açılışı | 0,20 sn | Klasik, sade: yükselen iki ince ton (E5 → A5), yumuşak giriş, hızlı sönüm |
| `dictation-end.wav` | **Yalnız iOS** dikte kapanışı | 0,20 sn | Açılışın aynası: inen iki ton (A5 → E5) |

## Favoriye ekleme sesi

Soft Tok ailesi: yumuşak tok + sinüs/ahşabımsı gövde. Cam çınlaması, metalik/keskin tiz (enerji ≤ 4 kHz) ve yankı YOK.
Seviye: telefon hoparlörü yaklaşığıyla (350 Hz altı kesik) ölçülen anlık yükseklik −20 LUFS (Soft Tok ≈ −22,2); tepe
−11,6 dBFS, kırpma yok.

Kalp animasyonuyla eşgüdüm (`ui/favorite-heart.tsx`): 0 ms dolma başlar → ≈120 ms ölçek tepesi (1,28) → 220 ms dolma biter →
≈350 ms yay sönümü. Ses bu anlara göre kurulu (tok = 0 ms, son ve en belirgin nota ≈ 110 ms, çözülme ≈ 220 ms) ve işlem
başarılı olunca kalp durumu değiştiği aynı anda (animasyonun başlamasından ≈ 30 ms önce; cihaz ses çıkış gecikmesini
dengeler) çalınır.

## Dikte sesleri neden yalnız iOS

- **Android:** konuşma tanıyıcı (Google hizmeti) kendi kısa açılış ve kapanış/hata sesini zaten çalar (günlükte
  `Playing beep com.google.android.tts:raw/open`). Uygulama ikinci bir ses çalmaz; yalnız hafif haptik verir.
- **iOS:** konuşma tanıma (`SFSpeechRecognizer`) ses çıkarmaz ve sistem dikte seslerini çalmak için genel API yoktur;
  bu yüzden bu iki özgün ses çalınır. Açılış sesi tanıma başlatılırken aynı anda çalar (bekleme yok), kapanış sesi kayıt
  bittikten sonra çalar.

Çalma altyapısı: `src/lib/sound.ts` (önceden yükleme, sessiz mod, `mixWithOthers`, üst üste binmeme, kayıt sürerken
yeni ses başlatmama). Etkileşim sesleri: `src/lib/ui-sounds.ts`; ses + haptik birleşimi: `src/lib/feedback.ts`.

## Güncel karar (Ocak 2027)

- Yanıt tamamlandı, favoriye ekleme, favoriden çıkarma ve "Mağazaya git": yalnız hafif haptik; ses çalınmaz.
  Diğer gündelik etkileşimler sessizdir.
- Bu dosyalar (`ai-done.wav`, `favorite-add.wav`) ve `sound.ts` altyapısı ileride kullanılmak üzere korunur; şu an
  `ai-done` ve `favorite-add` hiçbir yerden çağrılmaz.
- Android dikte sesi sistemden (Google tanıyıcı) gelir; uygulama dokunmaz ve "Sesler" anahtarından etkilenmez.
- "Sesler" ve "Titreşim" Ayarlar'da ayrı tercihlerdir (`prefs.sounds` / `prefs.haptics`).
- **Gerçek cihazda doğrulanacak (iOS):** dikte açılış/kapanış sesleri (`dictation-start/end`) yalnız iOS'ta çalar ve
  bu sürümde iOS cihazda denenmedi. Sessiz anahtarı, mikrofonla çakışma ve "Sesler" kapalıyken susma kontrol edilmeli.
