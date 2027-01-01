# Google internet sonuçlarının mobilde gösterimi (karar 0390)

31 Aralık 2026. Hukuki görüş değildir. Sonuç: **mobilde kapalı kalır.**

Okunan sayfalar: [Gemini API şartları](https://ai.google.dev/gemini-api/terms) ("Grounding with Google
Search", yürürlük 23 Mart 2026) ve [google-search belgesi](https://ai.google.dev/gemini-api/docs/google-search).

## Şartlar ne diyor

- Yalnız sana ait ve senin işlettiğin uygulamada kullanılır.
- Sonuç ve Search Suggestions yalnız soruyu gönderen kullanıcıya gösterilir.
- Değiştirilemez, araya başka içerik karıştırılamaz; bağlantı ile hedef arasına ara sayfa ve yönlendirme konamaz.
- Önbelleğe alma, çerçeveleme, dağıtma, analiz ve tıklama/bağlantı izleme yasak. Sınırlı istisna:
  yalnız sonuç METNİ, belirli amaçlarla (ör. sohbet geçmişi) en fazla iki yıl saklanabilir.

## Açık kalanlar

- Mobil uygulama, WebView ve öneri HTML'inin çizimi okunan sayfalarda **ele alınmıyor**.
- Şartların atıf yaptığı "Client Application Guidelines" sayfası okunmadı.
- Şartlardaki "profesyonel/ticari amaçlı geliştiriciler, tüketici kullanımı değil" cümlesinin bu ürün
  için yorumu hukuki sorudur; web'i de ilgilendirir.

## Olası teknik yol (uygunluk doğrulanırsa)

Öneri HTML'ini değiştirmeden göstermek için native WebView (`react-native-webview`); yeni mağaza
build'i gerekir. Sonuçlar saklanmadığı için (karar 0102) yalnız üreten istekte, geçici olarak
döndürülür; bağlantılar izlemesiz ve doğrudan açılır. Mobil görünüm şu an GET ile yeniden
okunduğundan ayrı, tek kullanımlık bir yanıt yolu gerekir.

## Açmadan önce

1. Guidelines sayfası okunur, WebView gösterimi için Google'dan ya da hukukçudan yazılı görüş alınır.
2. Ek çağrı ve maliyet ölçülür. Otomatik Shopping açık hesaplarda grounding zaten koşmuyor (0357).
