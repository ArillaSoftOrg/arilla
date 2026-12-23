# 0238 — Hepsiburada aramasında liste sonu 404'ü

**Karar:** Bir sorgunun 2. ve sonraki sayfasında gelen `404` liste sonu sayılır: birim `empty`
(`http_404`) yazılır, sorgu biter, sıradaki sorguya geçilir. İlk sayfadaki `404`, diğer beklenmeyen
yanıtlar ve engel yanıtları (401/403/429/503, yapı yokluğu) eskisi gibi koşuyu durdurur.
0117 madde 6 yalnızca bu durumda daralır.

**Gerekçe:** 4 Aralık 2026 koşu #14: sonucu az bir sorgunun 3. sayfası 404 döndü; koşu `aborted`
kapandı, 607 kayıt otomatik aktarıma girmedi (0228 yalnız `completed` koşuyu alır) ve kalan
sorgular atlandı.

**Reddedilen:** `aborted` koşuları otomatik aktarmak (gerçek engelle kesilen koşuyu da içeri alır).
