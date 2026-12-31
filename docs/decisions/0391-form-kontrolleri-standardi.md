# 0391 — Form kontrollerinin tek standardı

Tarih: 2026-12-31. Kapsam: public web (Design System 2.0, PR 3).

## Karar

Girdi, seçim kutusu ve çok satırlı alan görünümünü tek yerden alır: öğeye `data-control` yazılır,
kural `packages/ui/src/semantic.css` içindedir. `Input` ve `PasswordInput` aynı kuralı kullanır.
Değerler ve durumlar `docs/design.md` "Form kontrolleri" bölümündedir.

Formun metinli düğmeleri `Button` bileşenidir: 44 px (formun ana eylemi 52 px), `--radius-md`,
16 px (büyük boyda 18 px). Gönderim sürerken `disabled` + `aria-busy` alır.

## Gerekçe

Aynı kutu modeli en az yedi modülde ayrı ayrı yazılmıştı ve ayrışmıştı: 40–48 px yükseklik, 10 px,
12 px ve hap köşe, üç farklı devre dışı görünümü.

## Reddedilen alternatif

`Select` ve `Textarea` React bileşenleri: yalnız görünüm için yeni bileşen katmanı ve her formda
davranış riski. Bağımlılık eklenmedi.

## Kapsam dışı

- Ana sayfa arama ve sohbet yazma alanları, netleştirme ve arama sohbeti girdileri, Kütüphane
  araması: kapsayıcısıyla tek parça tasarlanmış alanlar.
- Anahtar (`role="switch"`), tema seçici, seçenek çipleri, renk ve seçim renkleri (karar 0376, 0384).
- `/teklifler` formu: aynı sayfadaki başka çalışma birleşince.
- `/yonetim` sayfalarının yerel girdileri.
- Onay pencerelerinin düğme dili (PR 8).
