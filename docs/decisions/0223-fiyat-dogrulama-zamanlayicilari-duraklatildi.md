# 0223 — Fiyat doğrulama zamanlayıcıları duraklatıldı

**Tarih:** 29 Kasım 2026
**Durum:** Kabul edildi. VPS'te `arilla-pricing-enqueue.timer` ve `arilla-pricing-verify.timer`
29 Kasım 2026'da kullanıcı onayıyla kapatıldı (`systemctl disable --now`).
**İlişkili:** 0113 (fiyat doğrulama ve kur), 0174 (iş sonucu sözleşmesi).

## Bağlam

- `pricing verify` 7 günde 1.400 istek aldı, **0** doğruladı: hepsi `unsupported` (`no_provider`).
  Aktif tekliflerin neredeyse tamamı AliExpress; bu kaynak için doğrulama sağlayıcısı yok.
- `pricing enqueue` 14,8 milyon aktif teklif üzerinde `ORDER BY last_seen_at` + `NOT EXISTS` tarıyor.
  29 Kasım 04:04'te 15 dakikalık `TimeoutStartSec` sınırına takıldı (önceki koşular 1–4 dk).
  Boşa veritabanı yükü ve yanlış alarm üretiyor; `job_run` kaydı da yazmıyor.
- Ürün şu an fiyat doğrulamaya ihtiyaç duymuyor (kullanıcı kararı).

## Karar

- İki zamanlayıcı kapatılır. `batch-timers` bunları `PAUSED` listesinde tutar: `install` kurmaz,
  açıksa kapatır. Unit dosyaları ve kod (`services/ingest/pricing`) yerinde kalır.
- `arilla-pricing-fx` (TCMB kuru) **etkilenmez**; USD/TL gösterimi buna bağlıdır.
- Yönetim panelinde `price_verify` artık zamanlanmış iş sayılmaz (gecikme uyarısı yok).

## Geri açma

Bir doğrulama sağlayıcısı eklendiğinde: önce `enqueue` sorgusu 15M teklif ölçeğinde ölçülür
(indeks ya da mağaza/limit kapsamı), sonra yeni kararla birimler `PAUSED`'dan `TIMERS`'a taşınır.

## Reddedilen alternatifler

- **Sorguyu hızlandırıp açık tutmak:** çıktısı kullanılmayan bir iş için indeks ve yazma yükü.
- **Yalnız VPS'te kapatmak:** sonraki `batch-timers install` sessizce geri açardı.
