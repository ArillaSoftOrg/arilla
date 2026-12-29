# 0326 — Canlı (internet) ürün görseli: sunucu aktarımı, ayrı bayrak, varsayılan KAPALI

**Durum:** ÜRETİMDE AÇIK (2026-12-29, ürün sahibi onayı; `CHAT_LIVE_IMAGES=on`). Görsel hakkı ve üçüncü taraf alan adı sorusu (0322 madde 9) hukuken yanıtlanmadı; ürün sahibi bu açık soruyla açtı. Geri alma: bayrağı boşaltıp web servisini yeniden oluşturmak. Ekranda görselli kartla doğrulama henüz yapılamadı. İkinci el ilan kartları (0342) bu yolu kullanmaz ve görselsizdir.
**İlişkili:** 0322 (madde 9), 0323 (oturum saklama), 0102/0106 (`store-image.ts` hotlink emsali), CLAUDE.md "üçüncü taraf CDN yok", `.claude/rules/web-ui.md`.

## Mevcut görsel altyapısı (incelendi)

- Sağlayıcı küçük görselleri (`encrypted-tbn[0-9].gstatic.com`) normalize edilir ve beyaz listeden geçer (`serpapi/normalize.ts`), ama canlı kartta `image` HİÇ kullanılmaz.
- CSP `img-src` `https:` izin verir; `next/image` uzak desen tanımlı değildir (yalnız yerel).
- Katalog dışı internet sonuçlarında (0102) görsel mağaza sayfasından çözülür ve tarayıcı doğrudan mağazadan yükler (hotlink). Bu, canlı alışveriş için uygun DEĞİLDİR: Google alan adından doğrudan yüklemek kullanıcı IP'sini ABD'ye aktarır ("üçüncü taraf CDN yok").
- Depolama (S3) ve görsel işleme hattı yalnız yüklenen/katalog görselleri içindir; sağlayıcı görselleri oraya KOPYALANMAZ (kural 3, 0323: harici içerik kalıcı saklanmaz).

## Karar

Tarayıcı Google'a gitmez; **same-origin sunucu aktarımı**:

1. Bayrak: `CHAT_LIVE_IMAGES=on` VE `LIVE_SHOPPING_LEGAL_APPROVED=true` birlikte (`isChatLiveImagesEnabled`). Hukuk bayrağı yoksa bayrak etkisizdir. Kart oluşturulurken kapalıysa adres bile saklanmaz.
2. Kart yalnız `/api/sohbet/<sohbet>/canli-gorsel/<ref>` yolunu taşır; sağlayıcı adresi karta, mesaj yüküne, tarayıcıya VERİLMEZ. Adres yalnız ≤ 30 dk sohbet oturum kaydında (Redis) durur ve sohbet/hesap silinince silinir (0323).
3. Rota (`fetchLiveChatImage`): oturum + ürün erişimi + `CHAT_LIVE_USERS` izni + sohbet sahipliği; adres istekten ALINMAZ (SSRF yok); yalnız `https://encrypted-tbn[0-9].gstatic.com`, kimlik bilgisi/port yok; `safeGet` `onlyHost` kipiyle (ilk adres VE her yönlendirme yalnız `encrypted-tbn[0-9].gstatic.com`; https, kimliksiz, standart port, IP değil; bağlantı anında genel IP denetimi; en çok 2 yönlendirme; adres/sorgu AYNEN korunur); boşta 3 sn + TOPLAM 5 sn (`AbortSignal.timeout`); 400 KB (üstü ya da kesilmiş gövde reddedilir); bildirilen uzunluk ≠ gelen ise reddedilir; gövde imzası JPEG/PNG/WebP olmalı (içerik türüne güvenilmez); yalnız `image/jpeg|png|webp` (SVG/HTML reddedilir); başlıklar: `nosniff`, `Referrer-Policy: no-referrer`, `CSP default-src 'none'; sandbox`, `CORP same-origin`, `Cache-Control: private, max-age=600`.
4. Sunucuda saklama/önbellek YOK; SerpApi kredisi harcanmaz (görsel çağrısı sağlayıcıya değil gstatic'e gider); `api_usage` satırı gerekmez (model/sağlayıcı kredisi değil).
5. Arayüz: 96×96 süs görseli (`alt=""`, başlık hemen altında), `loading=lazy`, `referrerpolicy=no-referrer`.

## Gözden geçirmede bulunan ve düzeltilen hata (PR #680)

`gstatic.com`, `toSafePublicUrl` engel listesindedir (alışveriş sayfası güvenliği); ilk sürüm sahte `fetchImage` ile test edildiği için gerçek `safeGet` her görsel isteğini reddederdi. `onlyHost` kipi ve gerçek `safeGet` ile (yalnız `node:https` sahte) yazılan `live-image-fetch.test.ts` bunu kilitler. Genel engel listesi başka çağıranlar için DEĞİŞMEDİ.

## Açık hukuki sorular (yanıtlanmadan bayrak açılmaz)

Google/SerpApi/mağaza koşullarında küçük görselin tüketiciye gösterimi; sunucunun görseli aktarması "önbellek/yeniden dağıtım" sayılır mı; mağaza/marka görsel hakkı. Taslak: `docs/legal-review/serpapi-canli-alisveris-taslak.md` bölüm 4-5 (soru 3'e eklendi).

## Etkinleştirme (hukuk yanıtı sonrası, ayrı onayla)

`CHAT_LIVE_IMAGES=on`; geri alma: boşalt (rota 404, kartlar görselsiz). Bayrak kapalıyken kartlarda kırık görsel olmaz (yol yalnız bayrak açıkken üretilir; eski kartlar ≤ 30 dk içinde sona erer).

## Reddedilen alternatifler

- Doğrudan hotlink (`<img src=gstatic>`): IP aktarımı + hukuk riski.
- `next/image` `remotePatterns` ile gstatic: Next optimizer da sunucuda indirir ve ÖNBELLEKLER (diskte saklama, kural 3 ve 0323'e aykırı), alan adı kalıcı beyaz listeye girer.
- Görseli S3'e kopyalamak: kalıcı harici içerik; hak sorusu en ağır hâliyle.
- `serpapi.com/images` vekil adresi: SerpApi kredisi/hız sınırı ve ek üçüncü taraf.
