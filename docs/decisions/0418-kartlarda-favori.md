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

## Mobilde durum okunamazsa

- Kalbin durumu ürün için yalnız sunucu "kayıtlı" ya da "kayıtlı değil" dediğinde bilinir. Okuma
  başarısızsa durum `okunamadı` kalır; boş kalp yanlış bir "kayıtlı değil" bilgisi olarak saklanmaz ve
  sonraki ekran odağında yeniden denenir.
- Bilinmeyen durumda kalbe basınca önce o ürün okunur. Okunamazsa hiçbir şey yazılmaz ve hata gösterilir;
  okunursa kayıtlıysa yapılacak bir şey kalmaz (yinelenen ses ya da titreşim yok), değilse eklenir.
- Durum oturum sahibine (hesap kimliği) bağlıdır. Çıkış ya da hesap değişiminde atılır; eski hesabın
  uçuştaki okuma ve yazma yanıtları yeni hesabın durumuna yazılmaz, geri bildirim vermez.

## Reddedilen

Kart başına istek; kalp durumunu sunucuda HTML'e basmak (sonradan eklenen kartlarda ikinci yol gerekir).

## Teslim

Web: arama, Keşfet, ana sayfa, Geçmişim, Hesabım, alternatifler (1/3); Trendler, Fiyatı Düşenler,
Fırsatlar ve paylaşılan sohbet (2/3). Native mobil (3/3, `docs/mobile-parity.md`): kartlarda ve ürün
sayfasında kalp, `GET library/ids`; mantık `apps/mobile/src/lib/saved-store.ts`.
