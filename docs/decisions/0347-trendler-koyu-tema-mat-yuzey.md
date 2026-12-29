# 0347 - Trendler: koyu temada yumuşak nötr mat ürün yüzeyi

**Durum:** Kabul edildi (ürün sahibi, 29 Aralık 2026; üç alternatif gerçek üretim fotoğraflarıyla
karşılaştırıldı, "A: yumuşak mat" seçildi). Yalnız `/trendler` listesi ve `/trendler/<slug>` detayı.
**İlişkili:** 0316 (editoryal tasarım; koyu kolaj yüzeyi), 0318 (özel kapak), 0092 (tema mekanizması).

## Bağlam

Beyaz zeminli ürün fotoğrafları koyu temada `--feature-ink` (saf beyaz) karo ve `brightness(0.9/0.92)`
filtresiyle gösteriliyordu: görünen zemin ≈ `#EBEBEB`, sayfa zeminine (`#0E0F11`) 16.09:1. Büyük
parlak bloklar koyu sayfada baskındı ve `filter` bütün karoyu (fotoğraf dahil) kısıyordu. Eski çözüm
(282eb091) yalnız kolajı kapsıyordu, araları `--paper` (siyaha yakın) yapıyordu ve #675'ten gelen detay
ürün karosunu hiç kapsamıyordu; bu yüzden birleştirilmedi. Siyah ayırıcı yerine mata yakın açık
ayırıcı seçildi.

## Karar

- İki yeni belirteç: `--media-mat` (karo/fotoğraf zemini) ve `--media-mat-gap` (kolaj karoları arası).
  Açık tema: `--surface` ve `--surface-raised` (eski değerlerin aynısı, açık temada görsel fark yok).
  Koyu tema: `#D7D9DA` ve `#C4C7C9` (sayfaya 13.54:1 ve 11.29:1; mat/ayırıcı 1.20:1).
- Belirteçler `tokens.css`'te iki koyu bloğa da yazılır; cihaz tercihi ve elle seçim aynı değerleri alır
  (eşitlik `theme-tokens.test.ts` ile denetlenir). Bileşen CSS'inde koyu tema seçicisi ve `filter` yoktur.
- `trendler-editorial.module.css` (`.collage`, `.collageTile`, `.collagePlaceholder`) ve
  `trend-detail.module.css` (`.tile`) bu belirteçleri okur.
- Fotoğraf `contain` + `multiply` ile aynen kalır: küçültme, kırpma, çerçeve, radyal gölge, vinyet yok.
- Özel editoryal kapak (`.cover`) ve global `ProductCard` değişmez.

## Gerekçe

Zemini filtreyle değil belirteçle yumuşatmak fotoğraf piksellerine dokunmaz; ürün renkleri en çok
%16 (beyaz zemin %84–86) kısılır. Tek kaynak belirteç olduğu için iki tema mekanizması ayrışamaz.

## Reddedilen alternatifler

- B (çerçeveli plaka): koyu kart içinde plaka; parlak alan küçülür, fotoğraflar ~%15 küçülür.
- C (spot ışığı): radyal zemin; kenara yakın ürün bölümleri %62'ye kadar kararır.
- `filter: brightness`: fotoğrafın kendisini de etkiler, eski çözümdü.

## Sınırlar

Tek ürün kapağı (`.cover[data-kind="product"]`) ve yer tutucu bu kararın kapsamı dışındadır.
