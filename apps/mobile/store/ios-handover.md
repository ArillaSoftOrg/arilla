# iOS teslim listesi (Mac'te yapılacak)

iOS bu depoda derlenmedi ve denenmedi. Adımlar ve kontrol listesi: [`../IOS-TEST.md`](../IOS-TEST.md).

## Gerekenler
| Konu | Kim | Not |
| --- | --- | --- |
| Apple Developer üyeliği ve Team ID | Hesap sahibi | Imzalama Xcode'da seçilir; repoya yazılmaz |
| App ID `com.manicepte.app` + Sign in with Apple | Hesap sahibi | |
| Sunucuda `APPLE_NATIVE_CLIENT_ID=com.manicepte.app` | Sunucu sahibi | Üretim değişikliği, ayrı onay |
| App Store Connect kaydı, gizlilik beyanları | Hesap sahibi | [`privacy-declarations.md`](privacy-declarations.md) |
| Demo hesap | Hesap sahibi | [`review-account.md`](review-account.md) |
| Mac (Xcode 26+, Node 24, CocoaPods), iPhone | Derleyen kişi | |

## Yapılandırma dosyaları
`app.config.ts` (izin metinleri, gizlilik bildirimi), `eas.json`, `package.json`,
`package-lock.json`.

## Teslim ölçütü
`IOS-TEST.md` listesindeki her madde sonuç, cihaz modeli, iOS sürümü ve commit ile işaretlenir.
Başarısız ya da denenemeyen madde "geçti" sayılmaz. İmzalama dosyası, sertifika ve parola repoya
konmaz.
