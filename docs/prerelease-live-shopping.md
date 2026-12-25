# Canlı alışveriş: üretime geçiş öncesi kontrol listesi (0322-0324)

Hiçbiri otomatik geçmez; her madde yazılı onay ister.

## Hukuk ve karar
- [ ] SerpApi/Google/mağaza şartlarında ticari gösterim, ≤ 30 dk oturum önbelleği ve bağlantı yönlendirme için yazılı onay (`LIVE_SHOPPING_LEGAL_APPROVED`).
- [x] CLAUDE.md kural 1 dar istisnası yazıldı (2026-12-19). [ ] Üretimde `CHAT_LIVE_ADVISOR` + `CHAT_ADVISOR_USERS` açılışı ayrıca onaylı; gerçek Gemini ile sohbet E2E tamamlanmadan açılmaz.
- [ ] `docs/kvkk.md` ve gizlilik metni: `external_click`, ≤ 30 dk geçici veri, saklama süresi kararı.
- [ ] SerpApi'den yazılı doğrulama (ticari gösterim, ≤ 30 dk önbellek, AI değerlendirmesi, Free plan): taslak mesaj `docs/legal-review/serpapi-canli-alisveris-taslak.md` bölüm 5.
- [ ] SerpApi panelinde ödeme yöntemi tanımsız ve "Automatic Early Renewal" kapalı (elle teyit); Free planda kota dolunca davranış sayfada yazmıyor.
- [ ] KVKK m.9 aktarım dayanağı (ABD, SerpApi) ve DPA/standart sözleşme.
- [x] `external_click` silme işi uygulandı: 90 gün, migration 0158 + günlük `cleanup-auth` adımı + test (karar 0325, 2026-12-25). [ ] Hukukçu 90 günü teyit eder; kamuya açık metin ancak o zaman süre söyler.
- [ ] Aydınlatma metni `apps/web/app/live-shopping-disclosure.tsx` hukukçu onaylı; gizlilik politikası tarihi güncellendi.
- [ ] Ürün görseli gösterimi AYRI karar (üçüncü taraf alan adı + görsel hakkı). Teknik çözüm hazır ve KAPALI (karar 0326: sunucu aktarımı, `CHAT_LIVE_IMAGES` + hukuk bayrağı); hak sorusu yanıtlanmadan açılmaz.

## Migration ve numara çakışması
- [ ] `ls packages/db/migrations` ve `git ls-tree origin/main` ile 0157 başka dalda alınmamış (2026-12-24 itibarıyla `origin/main` son = 0156, hiçbir uzak dalda 0157+ yok; ADR: `origin/main` son = 0321, bu çalışma 0322-0324).
- [ ] `docs/decisions` numaraları: `origin/main` son ADR = 0321 (erken erişim kaldırma), bu çalışma 0322-0324 aldı; migration 0157 (`origin/main` son = 0156). Birleştirmeden önce yeniden doğrula.
- [ ] `pnpm db:lint-migrations`, geçici instance'ta migration (karar 0148 staging doğrulaması).

## Regresyon kontrolleri
- [ ] **`trigger-alerts` entegrasyon testi (3 test):** izole DB'de, `APP_URL` ve `SMTP_HOST/SMTP_PORT/EMAIL_FROM` ortam değişkenleri YOKKEN başarısız olur; verilince 3/3 geçer (2026-12-19). Bu bir ortam kaynaklı hata olup regresyon bulgusu değildir; yine de yayın öncesi CI ortamında (`.env` ile) yeşil olduğu doğrulanmalı.
- [ ] Bilinen, bu işle ilgisiz kırmızılar: `settings.test.ts` ve `research-timeline.test.ts` (yerel Windows CRLF), `trendyol-category-tree` fixture. CI (Linux/LF) yeşil olmalı; olmazsa regresyon say.
- [ ] `tsc` (core, db, web), Biome, `src/chat`, `src/web-search`, entegrasyon (`live-chat`, `live-exit`), tarayıcı e2e (`chat-live-cards`).

## Bayraklar (hepsi kapalı başlar)
`CHAT_LIVE_SEARCH`, `CHAT_LIVE_OUTBOUND`, `CHAT_LIVE_ADVISOR`, `LIVE_SHOPPING_ENABLED`, `LIVE_SHOPPING_LEGAL_APPROVED`, `SERPAPI_API_KEY`.
- [ ] Gerçek sohbet E2E (CLAUDE.md "AI sohbet kabul testi") ve gerçek sağlayıcı E2E, onaylı kotayla.

## Ekip pilotu: etkinleştirme planı (2026-12-24)
Hiçbir adım otomatik değildir; her adım yazılı onay ister. Dağıtımdan sonra özellik KAPALIDIR (bayraklar boş).
1. PR birleşip dağıtıldıktan sonra migration 0157 (`external_click`) uygulandığını doğrula; bayrakların boş olduğunu doğrula.
2. Hukuki onay (ticari kullanım) ve KVKK metin güncellemesi tamam olmadan 3. adıma geçilmez.
3. VPS ortamı (yalnız sunucu): `SERPAPI_API_KEY` (sır), `LIVE_SHOPPING_ENABLED=true`, `LIVE_SHOPPING_LEGAL_APPROVED=true`, `CHAT_LIVE_SEARCH=on`,
   `CHAT_LIVE_USERS=<ekip app_user.id listesi>` (`*` YOK), `CHAT_LIVE_OUTBOUND=on`, düşük kredi tavanları (örn. günlük 10, saatlik 10),
   `LLM_COST_TRY_PER_USD=<tarihli kur>`. `CHAT_LIVE_ADVISOR` kapalı kalır.
4. SerpApi panelinde ödeme yöntemi tanımlı olmadığını teyit et; hesap ucundan bakiyeyi oku.
5. Ekip hesaplarıyla gerçek sohbet kabul testi (CLAUDE.md "AI sohbet kabul testi"): arama, alternatifler, bağlantı çözümleme, `/git/x`,
   `external_click`, tekrar tıklama (kredi harcamaz), yenilenmiş etiketi.
6. İzleme: `api_usage` (`live_shopping_search/_resolve`), Redis sayaçları, SerpApi hesap bakiyesi. Geri alma: `CHAT_LIVE_SEARCH` boşalt (anında kapanır).
7. `CHAT_LIVE_USERS=*` yalnız pilot değerlendirmesi ve ayrı onay sonrası.

## Ek (2026-12-25): kapsam kararları ve doğrulananlar
- Ücretli SerpApi planına GEÇİLMEZ; aylık 200 kredi tavanı korunur (kod tavanı ortamla yükseltilemez; test: `live-chat.test.ts` "tavan yükseltilemez").
- Kota dolunca (plan kapısı, sistem aylık/günlük/saatlik tavan, sağlayıcı 429) YALNIZ canlı arama "sınır/kota" der; katalog araması, filtre ve yorumlayıcı akışı etkilenmez (birim + `live-chat.integration.test.ts` senaryosu: aynı sohbette katalog sürer, sağlayıcıya gidilmez).
- `CHAT_LIVE_USERS=*` altında kullanıcı başına sınırlar ve sistem ortak tavanı testle doğrulandı. Gerçekçi sonuç: günlük 20 kredi kullanıcı sayısı artınca hızla dolar; bu beklenen davranıştır (özellik "kullanılamıyor" der).
- VPS komutları `docs/ops.md` "VPS komutları" bölümünde `compose.prod.yml`, `arilla-deploy` ve env örneklerinden türetildi; kapsayıcı adı tahmini yoktur. Üretimde henüz ÇALIŞTIRILMADI: dağıtımdan sonra 1-2 ve 6. adımlar doğrulanmalıdır.
