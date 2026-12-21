# Canlı alışveriş: üretime geçiş öncesi kontrol listesi (0321-0323)

Hiçbiri otomatik geçmez; her madde yazılı onay ister.

## Hukuk ve karar
- [ ] SerpApi/Google/mağaza şartlarında ticari gösterim, ≤ 30 dk oturum önbelleği ve bağlantı yönlendirme için yazılı onay (`LIVE_SHOPPING_LEGAL_APPROVED`).
- [x] CLAUDE.md kural 1 dar istisnası yazıldı (2026-12-19). [ ] Üretimde `CHAT_LIVE_ADVISOR` + `CHAT_ADVISOR_USERS` açılışı ayrıca onaylı; gerçek Gemini ile sohbet E2E tamamlanmadan açılmaz.
- [ ] `docs/kvkk.md` ve gizlilik metni: `external_click`, ≤ 30 dk geçici veri, saklama süresi kararı.

## Migration ve numara çakışması
- [ ] `ls packages/db/migrations` ve `git ls-tree origin/main` ile 0157 başka dalda alınmamış (2026-12-19 itibarıyla `origin/main` son = 0148, hiçbir uzak dalda 0157+ yok).
- [ ] `docs/decisions` numaraları: 0316 `claude/ambiguous-types` dalında kullanılıyor; 0322 ve 0323 bu çalışmada alındı, birleştirmeden önce yeniden doğrula.
- [ ] `pnpm db:lint-migrations`, geçici instance'ta migration (karar 0148 staging doğrulaması).

## Regresyon kontrolleri
- [ ] **`trigger-alerts` entegrasyon testi (3 test):** izole DB'de, `APP_URL` ve `SMTP_HOST/SMTP_PORT/EMAIL_FROM` ortam değişkenleri YOKKEN başarısız olur; verilince 3/3 geçer (2026-12-19). Bu bir ortam kaynaklı hata olup regresyon bulgusu değildir; yine de yayın öncesi CI ortamında (`.env` ile) yeşil olduğu doğrulanmalı.
- [ ] Bilinen, bu işle ilgisiz kırmızılar: `settings.test.ts` ve `research-timeline.test.ts` (yerel Windows CRLF), `trendyol-category-tree` fixture. CI (Linux/LF) yeşil olmalı; olmazsa regresyon say.
- [ ] `tsc` (core, db, web), Biome, `src/chat`, `src/web-search`, entegrasyon (`live-chat`, `live-exit`), tarayıcı e2e (`chat-live-cards`).

## Bayraklar (hepsi kapalı başlar)
`CHAT_LIVE_SEARCH`, `CHAT_LIVE_OUTBOUND`, `CHAT_LIVE_ADVISOR`, `LIVE_SHOPPING_ENABLED`, `LIVE_SHOPPING_LEGAL_APPROVED`, `SERPAPI_API_KEY`.
- [ ] Gerçek sohbet E2E (CLAUDE.md "AI sohbet kabul testi") ve gerçek sağlayıcı E2E, onaylı kotayla.
