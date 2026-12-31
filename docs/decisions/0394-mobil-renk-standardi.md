# 0394 - Mobil uygulama Design System 2.0 renk standardı

**Durum:** Kabul edildi (ürün sahibi, 31 Aralık 2026). Karar 0376 ve 0384'ü native mobil uygulamaya
genişletir; 0350'deki mobil mavi vurgunun yerini alır.

## Karar

- Mobil, web'in rol belirteçlerini kullanır: `npm run tokens` artık `tokens.css` ile birlikte
  `semantic.css` dosyasını da okur. Renk değeri koda yazılmaz.
- Dolu lime: giriş, ana mağaza yönlendirmesi (ilk stoktaki teklif), sohbet gönder ve seçim gönder,
  karşılama ekranındaki "Başla".
- Siyah/beyaz: "Yeni sohbet" ve işlevsel onaylar (izin verme, sesle yazmaya devam, bağlantı ekleme,
  sorun gönderme).
- Nötr: sağlayıcı girişleri, Kaydet, Vazgeç, diğer mağaza düğmeleri, oturum kapatma.
- Seçili (çip, sol panel, tema menüsü): `--selected-bg` / `--selected-ink`, 600.
- Anahtar web'deki gibidir (`--feature-bg` yol, `--feature-accent` düğme). Profil harfi
  `--avatar-bg` / `--avatar-ink`.
- Kırmızı yalnız hata, kalıcı silme ve dolu favori; yeşil tasarruf ve başarı. İmleç gibi sistem
  renkleri değişmez.
- Uygulama içi tema seçimi klavye ve sistem sayfalarına da uygulanır (`Appearance.setColorScheme`).

## Not

`semantic.css` ve `docs/design.md` içindeki "yalnız web" ifadeleri renk rolleri için geçerli değildir;
CSS dosyasının yorumu bir sonraki web işinde güncellenir (bu iş web koduna dokunmaz).

## Reddedilen

- Seçili renklerini mobilde elle yazmak: web ile ayrışır.
- Rol adlarını `tokens.css`'e taşımak: web kodu değişir (karar 0376).
