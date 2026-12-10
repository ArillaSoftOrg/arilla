# 0266 — Canlı araştırma zaman çizelgesi (öneri; ürün onayı bekliyor)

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

## Ayrı ürün kararı önerisi: 0251 ile ilişki (ONAY BEKLİYOR)
0251, gönderilen metnin hemen görünmesini ve beklemede **süreye dayalı** metinleri (`chat-progress.ts`) getirdi ve gerçek aşama için
`CHAT_SSE` gerektiğini not etti. Bu karar 0251'i değiştirmez. Önerilen ürün kararı: bayrak açıldığında, gerçek olay VARSA süreye
dayalı bekleme satırı yerine çizelge gösterilsin; olay yoksa 0251 davranışı aynen kalsın. Ek olarak "tamamlanınca daraltılmış çizelge"
0251'in blok sırasına yeni bir satır ekler (sekmelerin altı, kartların üstü); bu yerleşim onay ister. Onay gelene kadar bayrak kapalı kalır.
