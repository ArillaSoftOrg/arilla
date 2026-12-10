# 0266 — Canlı araştırma zaman çizelgesi

Tarih: 10 Aralık 2026. Bağlı: 0233 (tur snapshot'ı), 0247 (tur olay akışı/SSE), 0251 (okuma düzeni; süreye dayalı bekleme metinleri).

## Karar
Sohbet bekleme göstergesi, mevcut `chat_turn_event` olaylarından (aynı SSE akışı, aynı kalıcı kayıtlar) hesaplanan dikey bir
araştırma çizelgesidir. Yalnız gerçekten gerçekleşen olay gösterilir; sabit aşama listesi, süreye dayalı tahmin ve yapay bekleme yoktur.
- Olay -> aşama: `stage:interpreted` (niyet anlaşıldı), `stage:searching` (katalog araması), `results{count}` (LİSTELENEN ürün sayısı),
  `clarify`, `actions`, `partial_error`, `done{outcome}` (tamamlandı / sonuç yok / zaman aşımı / hata / kesinti).
- Sayı anlamı: yalnız `results.count` = kullanıcıya listelenen sonuç. Aday ve "değerlendirilen" ürün sayısı olay akışında yoktur; metinde "bulundu/incelendi" denmez.
- Bayrak: `CHAT_RESEARCH_TIMELINE=on` (varsayılan KAPALI). Canlı olaylar `CHAT_SSE=on` ister; SSE yoksa mevcut bekleme satırı aynen kalır.
  Tamamlanmış çizelge kalıcı olaylardan okunur (Suspense içinde; ürün kartlarını bekletmez); olaysız eski sohbette hiçbir şey çizilmez.
- Yeni olay altyapısı, yeni yoklama, ek model çağrısı yoktur. Arama/sıralama değişmez. Research Planner olayları `TimelineRule` eklenerek bağlanır.

## Reddedilen
Süreye dayalı sahte aşamalar; ikinci olay tablosu; yeni yoklama; "N ürün incelendi" gibi doğrulanamayan sayılar.

## Sınırlar
Karşılaştırma için `chat_turn_event` olayı yoktur; `comparison` aşaması etiket olarak hazırdır, olay gelene kadar çizilmez.
`block`/`actions` olaylarını şu an üreten kod yoktur; kurallar hazırdır.

## 0251 ile ilişki (kullanıcı onayladı, 10 Aralık 2026)
Dar istisna: bayrak açıkken gerçek olay varsa süreye dayalı bekleme satırı yerine çizelge gösterilir; olay
yoksa 0251 davranışı aynen kalır. Tamamlanmış (daraltılmış) çizelge sekmelerin altında, kartların üstündedir.

## Gerçek uygulamada doğrulanan sınırlar (10 Aralık 2026, yerel E2E)
- Canlı çizelge yalnız istemcinin akış açtığı yolda vardır: yeni sohbetin ilk turu ve tur sürerken sayfa yenileme. Sohbet içi takip
  mesajları `runTurnAction` ile beklenir (akış yok): mevcut bekleme satırı görünür, tamamlanınca çizelge kalıcı olaylardan gelir.
- `done` bugün yalnız `ok | clarify | answered | failed` üretir; `no_results`, `timeout`, kesinti eşlemeleri hazır ama üretilmiyor
  (boş sonuç `results{count:0}` ile, model zaman aşımı `failed` ile görünür).
- Yanıt yazıldıktan sonra `results/done` kısa süre gecikebilir; kalıcı okuma tur kapanana kadar en çok 6 kez 500 ms arayla
  yeniden okur (`Suspense` içinde; kartları bekletmez). Bu sürede de kapanmazsa o yüklemede çizelge çizilmez.
- Saklama: olaylar konuşmayla birlikte silinir (90 gün, cascade). `sweepTurns` (biten turun olaylarını 7 günde siler) tanımlı ama
  çağıranı yoktur; bağlanırsa 7 günden eski sohbetlerde çizelge sessizce görünmez.
