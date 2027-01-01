# 0395 — Onay pencereleri standardı (Design System 2.0, PR 8)

## Karar

1. Public web'deki onaylar (sohbet, geçmiş ve hesap silme; üç oturum sonlandırma) tek bileşeni
   kullanır: `packages/ui/src/ConfirmDialog.tsx`. Geçmişi sil, sayfaya açılan panel olmaktan çıktı.
2. Kalıcı silme onayı dolu `--alert` (`Button variant="danger"`), diğer onaylar siyah/beyaz; lime yok.
3. "Tüm oturumları sonlandır" tetikleyicisi nötrdür; "Tehlikeli işlemler" bölümünün başlığı ve
   çerçevesi aynı kaldı. "Hesabı sil" tetikleyicisi uyarı renginde kalır.
4. İlk odak şifre istense de "Vazgeç"tedir.
5. İşlem sürerken odak pencerede tutulur; böylece art arda Escape pencereyi kapatmaz. Pencereyi
   kapatan Escape `defaultPrevented` ile işaretlenir, Kütüphane menüsü bu tuşla kapanmaz.
6. Onay etiketleri işlemi adlandırır ("Sohbeti sil", "Geçmişi sil", "Hesabımı sil").

Sunucu eylemleri, sahiplik, şifre ve yeniden giriş denetimleri değişmedi.

## Gerekçe

Aynı iş üç ayrı kalıpla çiziliyordu; geçmiş paneli modal değildi ve düğme sırası tersti; kalıcı
silmelerin ikisi nötr görünüyordu.

## Kapsam dışı

Yönetim paneli pencereleri, fotoğraf izni balonu, geri bildirim, giriş ve çerez pencereleri.

## Reddedilen

- Dar ekranda her zaman alt alta dizmek: sığan düğmeler yan yana kalır.
- Şifre istenen pencerede odağı şifre alanına vermek: ürün sahibi güvenli düğmeyi istedi.
