# 0310 — Yönlendirme: katalog yeterliyse haricî araştırma yok, tek karar noktası

## Bulgu (canlı kayıtlar, 16 Ara, kullanıcı 1, sohbet b5d0cc3c)
- **Neden araştırmaya gitti.** (1) `planResearchTurn` ön süzgeci (soru eki regex'i) mesajı yönlendiriciye
  gönderdi; araştırma satırı olan sohbette (`!last`) HER mesaj gönderiliyordu. (2) `DIRECTOR_SYSTEM`
  sözleşmesi "karşılaştırma, seçim ya da ihtiyaca göre tavsiye = full" ve "yeni koşul (bütçe...) yeniden
  araştır" diyordu; yönlendirici kataloğun yeterliliğini görmüyordu (yalnız başlıklar). (3) Adı belli iki
  model karşılaştırması `floor: "full"` ile modelin kararını ezip araştırmaya zorluyordu. (4) Yönlendirici
  zaman aşımına/hataya düşünce `candidate.direct` ile araştırma yine başlıyordu (motor kararı yeniden soruyordu).
- **Maliyet/gecikme (TRY, gerçek `api_usage`).** Pa sorusu: 3 çağrı 0,36 TL; S10/S10+ karşılaştırması: 16 çağrı
  2,33 TL; 15.000 TL bütçesi: 22 çağrı 3,11 TL (3.8-flash yönlendirici + 3.5-flash-lite okuyucu + Perplexity).
- **Muhasebe açığı.** 15 sn'lik yönlendirici zaman aşımından sonra dönen çağrı kaydedilmiyordu (Pa turu).

## Karar
1. **Tek yönlendirme kararı:** yönlendirici önce katalog + sohbet hafızasına bakar (gösterilen ürünler fiyatla,
   bilinen bütçe/tercih, önceki araştırma). Yeterliyse `depth: none` → mevcut katalog yolu (arama/bütçe yaması,
   safe-compare, Composer, genel bilgi). Haricî araştırma YALNIZ kullanıcı güncel/bağımsız bilgi istiyorsa ya da
   kanıt katalogda ve sohbette yoksa. Kelime listesi/kategori kuralı eklenmedi; karar modelin gerekçesiyle
   (`reason`) alınır, ön süzgeç yalnız maliyet kapısıdır.
2. **Başlık/satıcı bilgisi bağımsız ölçüm değildir** (sözleşmede yazılı).
3. `floor` yönlendirici kararını ezmez (yalnız bekleyen soru cevabında yönlendirici yokken).
4. Yönlendirici hatası/zaman aşımı: araştırma BAŞLAMAZ (katalog yolu); yalnız bekleyen araştırma sorusunun
   cevabı araştırmaya gider.
5. Her çağrı hemen `api_usage`'a yazılır (geç dönen dahil). `[sohbet] route` yapısal karar kaydı (kişisel veri yok).
6. Çağrı muhasebesi: normal sohbet (araştırma erişimsiz) ≤2 çağrı; araştırma erişimli turda yönlendirici çağrısı
   araştırma bütçesine yazılır (`chat.research`), ayrı raporlanır. Model değişmedi.

## Reddedilen
- Yönlendiriciyi her turda zorunlu çalıştırmak (gecikme/maliyet).
- Kelime listesiyle "araştırma/katalog" ayrımı.
- Yönlendirici hatasında araştırmaya düşmek (sürpriz maliyet).
