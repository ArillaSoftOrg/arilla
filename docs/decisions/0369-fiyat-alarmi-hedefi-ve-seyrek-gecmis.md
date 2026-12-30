# 0369: Fiyat alarmı hedefi ve seyrek fiyat geçmişi

## Karar

- **Hedef fiyat güncel fiyatın altında olmalı.** Kural `createAlert` içindedir (ürün sayfası ve
  sohbet aynı yoldan geçer). Güncel fiyat, stokta olmadığı bilinmeyen doğrulanmış TRY tekliflerin
  en düşük fiyatıdır (`alertReferencePriceKurus`). Böyle bir teklif yoksa hedef fiyat alarmı
  kurulmaz; ürün sayfası boş durum gösterir. Teklifler var ama hiçbiri satılmıyorsa stok alarmı
  önerilir (değişmedi).
- **Tetikleme yalnız TRY teklife bakar.** Hedef kuruştur; yurt dışı teklifin cent tutarı
  karşılaştırılmaz.
- **Misafirin hedefi adreste taşınır** (`/urun/<slug>?alarm=<kuruş>`, giriş `next` yolu). Girişten
  sonra alan doldurulmuş açılır; alarm yalnız kullanıcı onaylayınca kurulur.
- **Giriş penceresi işlemi söyler** (kaydetme, fiyat alarmı, stok bildirimi).
- **Fiyat geçmişi:** gözlem yoksa grafik ve eksen yok; tek gözlemde fiyat ve tarih yazılır, grafik,
  uç değer ve değişim yok. Sıfır tutar gözlem sayılmaz. Açılış dönemi, seride varsa en az iki
  gözlem içeren dönemdir.

## Gerekçe

Güncel fiyata eşit ya da üstündeki hedef ilk koşuda tetiklenir. Boş seri 0–0,01 TL eksenli bir
grafik çiziyordu.

## Reddedilen alternatifler

- Yalnız istemcide doğrulamak: server action gövdesi istemciden gelir.
- Hedefi `localStorage`/`sessionStorage` ile taşımak: CLAUDE.md depolamaya bağlı akış istemiyor;
  e-postayla kayıt doğrulaması başka sekmede açılır.
- Girişten sonra alarmı kendiliğinden kurmak: hazırlanmış bir bağlantı onaysız alarm kurdurabilirdi.
