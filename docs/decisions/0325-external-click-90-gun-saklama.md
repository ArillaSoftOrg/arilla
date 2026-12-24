# 0325 — `external_click` saklama süresi: 90 gün ve otomatik silme

**Durum:** TEKNİK UYGULAMA HAZIR (ürün sahibi yönlendirmesi, 2026-12-25: "90 günlük saklama süresini değerlendir, gerekli onayla otomatik silme mekanizmasını hazırla"). Bu karar HUKUKİ onay DEĞİLDİR: süre ve gerekçe hukukçu görüşüne sunulacak (`docs/legal-review/serpapi-canli-alisveris-taslak.md` bölüm 3). `LIVE_SHOPPING_LEGAL_APPROVED` bu çalışmayla DEĞİŞMEDİ.
**İlişkili:** 0323 (kayıt), 0049 (kişisel veri saklama süreleri), 0021 (DEFINER istisnası), `docs/kvkk.md`.

## Değerlendirme: 12 ay (önceki öneri) yerine 90 gün

| Ölçüt | 12 ay | 90 gün |
|---|---|---|
| Amaç (kötüye kullanım + ürün ölçümü) | Aşıyor: ölçüm ve kötüye kullanım sinyali haftalar/aylar içinde okunur | Yeterli: aylık kıyas için en az 3 tam ay tutulur |
| Veri en azı (KVKK m.4: amaçla sınırlı ve ölçülü) | Zayıf: kullanıcı kimliği + anonim oturum + mağaza ana makinesi 1 yıl | Güçlü |
| Projedeki emsal | `click` 5 yıl (mali kayıt/komisyon) UYGULANMAZ, çünkü bu kayıt komisyon/dönüşüm kaydı değildir | Sohbet geçmişi 90 gün (0074), sorgu yorumları 90 gün (0059), arama kalitesi özeti 90 gün (0054): aynı sınıf veri aynı süre |
| Tutarlılık | Sohbet 90 günde silinir; çıkış kaydı sohbetten 9 ay uzun yaşar ve ilişkilendirilebilir | Çıkış kaydı sohbetle birlikte (≤ 90 gün) gider |
| Mali/yasal saklama zorunluluğu | Yok (komisyon/gelir yok, 0323) | Yok |
| Dezavantaj | | 90 günden eski kötüye kullanım analizi yapılamaz; yıllık mevsimsellik kıyası yok (bu kayıt için gerekmez; toplulaştırılmış, kimliksiz sayılar ayrı tutulabilir) |

**Sonuç:** 90 gün önerilir ve uygulandı. Daha uzun bir süre gerekirse yeni migration ve yeni karar ister (aşağıya bakın); süre koddan/ortamdan değiştirilemez.

## Mekanizma

- **Migration 0158**: `purge_external_click(p_limit integer)` — `SECURITY DEFINER`, yalnız `created_at < now() - 90 gün` satırlarını siler. **90 gün işlevin içinde sabittir** (parametre değildir): uygulama kodu ya da ele geçirilmiş bir uygulama kimliği eşiği kısaltıp taze kayıt silemez; 0157'nin "yalnız ekleme" garantisi 90 gün boyunca aynen sürer. `arilla_app` tabloya DELETE/TRUNCATE yetkisi ALMAZ.
- **Neden DEFINER (0021 istisnası):** 0049'daki gibi uygulama rolüne DELETE vermek `external_click`'in yalnız-ekleme niteliğini ve "taze kayıt silinemez" sertliğini bozardı. Sertleştirme: sabit `search_path`, dinamik SQL yok, `EXECUTE` PUBLIC'ten alındı ve yalnız `arilla_app`'e verildi, parti tavanı 10.000, `FOR UPDATE SKIP LOCKED`, yalnız sayı döner. `db:verify` DELETE/TRUNCATE'in 42501 ile engellendiğini ve işlevin çağrılabildiğini sınar.
- **Çağrı:** günlük `/api/cron/cleanup-auth` içinde yalıtılmış adım (`purgeExpiredExternalClicksSafely`; yeni cron/timer yok). Partilerle (5.000 × en çok 20 tur), idempotent. Hata ya da parti tavanı koşuyu `partial` yazar, diğer saklama işlerini durdurmaz.
- **Hesap silme:** `user_id` boşaltma davranışı (0157) değişmedi; satır ≤ 90 gün sonra silinir.
- **Testler:** `live-click-retention.integration.test.ts` (89 gün korunur, 91 gün silinir, idempotent, parti tavanı, doğrudan DELETE/TRUNCATE reddi, EXECUTE yetkileri, hata yalıtımı).

## Kamuya açık metin

`docs/kvkk.md` satırı ve hukuk taslağı 90 günü yazar. `live-shopping-disclosure.tsx` (hukukçu onaylı metin) BU PR'da DEĞİŞTİRİLMEDİ: süre cümlesi eklenecekse hukukçu onayıyla, iş üretimde çalışmaya başladıktan SONRA eklenir (kural: metin yalnız uygulanan davranışı söyler).

## Üretimde doğrulama (dağıtım sonrası)

Runbook: `docs/prerelease-live-shopping.md` "VPS komutları". Özet: 0158 `schema_migration`'da; `purge_external_click` DEFINER ve PUBLIC'e kapalı; bir sonraki `cleanup_auth` koşusu `success`.

## Geri alma

Önce kod (`cleanup-auth` adımı hata verirse yalıtılmıştır); gerekirse `DROP FUNCTION purge_external_click(integer)`. Veri etkilenmez.

## Reddedilen alternatifler

- `arilla_app`'e `DELETE` vermek: taze kaydın da silinebilmesi, yalnız-ekleme garantisinin kaybı.
- Süreyi ortam değişkeniyle ayarlanabilir yapmak: sessiz kısaltma/uzatma; sabit eşik denetlenebilirdir.
- Ayrı cron/timer: yeni işletim yüzeyi; mevcut günlük temizlik yeterli (karar 0049).
- 12 ay: yukarıdaki tablo.
