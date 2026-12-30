# 0361 — Oturum süreleri ve yönetim yetkisinin site oturumundan ayrılması

**Tarih:** 30 Aralık 2026
**Durum:** Kabul edildi. 0044'ün madde 3 ve 4'ünü değiştirir.

## Sorun

- Yönetim süresi dolunca `session` satırı siliniyordu; personel sitenin tamamından çıkıyordu (12 saat / 30 dakika).
- Hareketsizlik `last_used_at` ile ölçülüyordu. Her site isteği bu alanı yazdığı için sınır atlatılabiliyordu;
  `/api/yonetim/*` 401 döndükten sonra ikinci isteği kabul ediyordu.
- Normal oturum 90. günde, aktif kullanıcı için de bitiyordu.

## Karar

1. **Yönetim yetkisi** normal oturumun üstünde ayrı bir penceredir: son kimlik doğrulamasından (`created_at`)
   itibaren **7 gün**, hareketsizlik **24 saat**. Sona erince yalnız yönetim erişimi düşer; oturum silinmez.
2. **Hareketsizlik saati** yeni `session.admin_last_active_at` alanıdır (yoksa `created_at`). Onu yalnız
   `POST /api/yonetim/etkinlik` yazar; istemci güvenilir tıklama, tuş ve girdi olaylarında (en fazla 5 dakikada
   bir) çağırır. Sayfa çizimi, server action, yoklama ve diğer API'ler yazmaz. Süresi dolmuş oturumu canlandırmaz.
3. **Normal oturum:** kayan **90 gün**, girişten itibaren mutlak **180 gün**. Sayfa gezinmesinde (`proxy.ts`, GET,
   `/api` hariç) `expires_at` en fazla günde bir ileri alınır ve çerez aynı ana kadar yazılır. Mobil uygulamada
   aynı yenileme Bearer doğrulamasında yapılır.
4. **Taze giriş (son 1 saat) gereken işlemler:** mağaza aç/kapat, kampanya gerçek gönderimi, başkasının
   oturumlarını kapatma, tam iletişim bilgisini gösterme, bakım kipi, takip bağlantısı yazımı, veri zekâsı
   üretim/dışa aktarma/indirme, katalog toplama koşusu başlatma ve indirme onayı.
   **İstenmeyen:** trend, koleksiyon, terim, kapak ve tematik vitrin düzenlemeleri (rutin içerik; yetki, gerekçe
   ve denetim kaydı aynen kalır). Bu, 0086, 0149, 0318 ve 0359'daki taze giriş şartını kaldırır.

## Sonuçları

- Uygulama anında 24 saatten eski oturumla yönetime gelen personel bir kez yeniden giriş yapar.
- Ele geçirilmiş bir yönetim çerezi en fazla 7 gün (önceden 12 saat) yönetim erişimi verir. Kritik işlemler
  yine 1 saatlik taze giriş ister; "tüm cihazlardan çıkış" ve yönetici iptali anında etkilidir.
- Çalınmış ve kullanılan bir normal oturum en fazla 180 gün yaşar (önceden 90).
- Etkinlik bildirimi istemciden gelir; çerezi ele geçiren biri de gönderebilir. Bu, hareketsizlik sınırının
  bilinen sınırıdır; azami süre ve taze giriş sunucuda hesaplanır.

## Reddedilen alternatifler

- Ayrı yönetim oturumu tablosu ya da ikinci çerez: tek alan yeterli.
- Her sunucu isteğini etkinlik saymak: yoklayan bir sekme oturumu sonsuza dek açık tutar.
- Ayrı yönetim alan adı (0056) tek başına: hareketsizlik açığını kapatmaz.
