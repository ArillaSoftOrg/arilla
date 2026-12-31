# 0378 — Hesap merkezi: ortak gezinme ve düzen

**Tarih:** 30 Aralık 2026
**Durum:** Kabul edildi. Sunum değişikliğidir; sunucu eylemleri, veri ve yetki aynıdır.

## Karar

1. `/hesap/*` tek tasarım sistemi kullanır (`account.module.css`, `account-ui.tsx`): masaüstünde sol
   gezinme, mobilde `/hesap` menü, alt sayfalarda geri bağlantısı.
2. `/hesap` alışveriş merkezidir: Kaydettiklerim, Alarmlarım, Geçmişim, Kütüphane, son bakılanlar. Davet
   ikincildir; görünüm ve güvenlik ayarları alışveriş alanlarından çizgiyle ayrılır.
3. "Yönet" menüsü kalktı. Hesap silme Güvenlik (`/hesap/sifre`) sayfasının "Tehlikeli işlemler"
   bölümündedir. Personel ve e-postasız hesaplar bu sayfadan artık yönlendirilmez; şifre bölümü onlarda
   çizilmez.
4. Mevcut oturum görünür "Mevcut oturum" başlığı altında ayrı durur; satırda ayrıca rozet yoktur. Aynı adlı
   oturumlar giriş sırasına göre numaralanır.
8. İki onay (oturum sonlandırma, hesap silme) tek pencereyi kullanır (karar 0395 ile `packages/ui/src/ConfirmDialog.tsx`):
   yerel modal `<dialog>`, Escape, kaydırma kilidi, odağın geri verilmesi, görünür alana göre yükseklik.
   Hesap silme onay düğmesi dolu uyarı rengindedir. Silme ve yeniden doğrulama koşulları değişmedi.
5. Kütüphane'nin ayrı rotası yoktur; `LibraryMenu` sayfaya özgü tetik görünümü alır, panel aynıdır.
6. Lime dolgu mevcut `--feature-accent` belirtecidir, üstündeki ikon/metin `--feature-bg`. Açık zeminde
   metin rengi olarak kullanılmaz. Yeni belirteç yok.
7. Puan/lig için yer tutucu çizilmez; sonradan kendi bölümüyle eklenir.

## Gerekçe

Sayfalar birbirinden bağımsız dar sütunlardı; alışveriş bölümleri yalnız başlık menüsünden bulunuyordu.

## Reddedilen alternatifler

- Oturumları tablo olarak göstermek: mobile doğal uyarlanmıyor.
- Kütüphane için yeni rota: aynı içeriğin ikinci gösterimi ve yeni işlev olurdu.
- Mobilde alt gezinme çubuğu: site başlığı ve menüsü yanında ikinci bir gezinme olurdu.
