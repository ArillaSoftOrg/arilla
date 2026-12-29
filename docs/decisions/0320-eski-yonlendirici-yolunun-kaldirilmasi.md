# 0320 — Eski araştırma yönlendirici yolunun kaldırılması

Durum: kabul. 0312'yi (Director) tamamlar; 0275/0310'un yönlendirici çağrısını yürürlükten kaldırır.

## Karar
- Sohbet turunda araştırma kararını veren tek yer Director'dır (yorumlayıcı çağrısının `moves[]` alanı, `research` hamlesi).
  Ayrı yönlendirici çağrısı (`directTurn`, `chat.research` yönlendirme satırı), regex ön süzgeci (`planResearchTurn`,
  `looksLikeResearchQuestion`, `asksExternalInfo`) ve yönlendiricinin soru/araştırma kartı üreticileri (`research-turn.ts`) silindi.
- Araştırma, `CHAT_DIRECTOR=on` + `CHAT_DIRECTOR_USERS` (`*` kabul edilmez) ve mevcut araştırma bayraklarıyla (`CHAT_RESEARCH`,
  `RESEARCH_LEGAL_APPROVED`) açılır. Director kapalıysa araştırma başlamaz; sohbet yorumlayıcı + Composer ile sürer.
- Araştırma motoru (`research/`: planlama, okuma, doğrulama, bütçe) ve koşu kuyruğu değişmedi. `queueResearchRun` yalnız
  Director kapsam kararını (`plan.decided`) yazar; eski `research_run.plan` kayıtları (directive) okunmaya devam eder.

## Gerekçe
- Canlı kabulde (masaüstü + mobil, gerçek Gemini, 17–19 Aralık) Director tüm senaryolarda doğru hamleyi seçti; normal sohbet
  ≤2 mantıksal çağrıda kaldı. Eski yol iki karar noktası, ek çağrı (3. çağrı) ve çakışan sorumluluk demekti.
- Geri alma yolu artık "Director kapat" = araştırmasız temel sohbet. Araştırmanın kendisi bayrakla (`CHAT_RESEARCH`) kapatılır.

## Reddedilen
- Eski yolu bayrak arkasında tutmak: iki karar mekanizmasının test/bakım yükü, ve yönlendiricinin 14 mesajlık bağlamı
  modele ayrıca göndermesi (KVKK yüzeyi).

## Sonuçlar
- `research-routing`, `research-turn` testleri silindi; araştırma entegrasyon testleri Director `research` hamlesiyle yazıldı;
  "karar 0275" yönlendirici akış testi Director testleriyle (`director.integration.test.ts`) karşılandı.
- Sunucu `service.ts` ~190 satır küçüldü; `researchAsk`/`directorAsk` (yönlendirici sorusu) yolu kalktı. Soru kararı
  `decideNextStep` + soft ask ile devam eder.
