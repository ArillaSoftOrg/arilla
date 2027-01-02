# 0418 — Katalog ürünü kartlarında favori kalbi

**Tarih:** 2027-01-02
**Durum:** kabul edildi (plan: `docs/favorites-on-cards-plan.md`)

## Karar

- Katalog ürünü gösteren kartlarda sohbetteki kalbin aynısı bulunur. 0399'daki "Keşfet ve Fiyatı
  Düşenler'de favori yok" istisnası kalkar.
- Durum istemcide, sayfa başına tek istekle okunur (`listSavedProductIds`). Misafir için istek yoktur.
- Misafire giriş penceresi yalnız kalbe basınca açılır (0002).
- Katalog kimliği olmayan kartta (internet araması, canlı alışveriş, ikinci el) kalp yoktur (0102, 0323).
- Kaydetme eylemi sayfayı yeniden doğrulamaz: Keşfet sırası basınca değişmez.

## Gerekçe

Kaydetme yalnız ürün sayfasında ve sohbette mümkündü; listelerde gezerken ürün ayrılamıyordu.

## Reddedilen

Kart başına istek; kalp durumunu sunucuda HTML'e basmak (sonradan eklenen kartlarda ikinci yol gerekir).

## Teslim

Web: arama, Keşfet, ana sayfa, Geçmişim, Hesabım, alternatifler (1/3); Trendler, Fiyatı Düşenler,
Fırsatlar ve paylaşılan sohbet (2/3). Native mobil ayrı PR'da (3/3, `docs/mobile-parity.md`).
