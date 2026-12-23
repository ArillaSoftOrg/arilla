# 0248 — Sohbet bağlamının sıkıştırılması ve sohbette saklı IntentV2

**Tarih:** 5 Aralık 2026
**Durum:** Kabul edildi (sohbet asistanı planı rev3, G / F6). Bayrak `CHAT_CONTEXT_V2`, varsayılan kapalı.
**İlişkili:** 0074, 0091 (görsel özeti), 0171/0176 (IntentV2), 0234 (çağrı bütçesi), 0244 (metrikler).

## Karar

1. **Sıkıştırılmış bağlam (`compactTranscript`).** Modele son 12 mesaj yerine şunlar gider:
   - güncel niyet (`current_intent`) ve açık soru (zaten vardı);
   - son 2 kullanıcı mesajı;
   - son asistan mesajının ilk 200 karakteri;
   - görselli ya da görsel özetli en son mesaj (0091; her zaman korunur).

   Mesajların sırası korunur. Eski mesajlar modele gitmez, çünkü niyet onların birikmiş hâlidir.
2. **Sohbette IntentV2, çağrısız.** Sohbet araması, sorgunun **saklanmış ve doğrulanmış** IntentV2
   yorumunu (`storedOnly`) yalnızca boş filtre alanlarına uygular (`applyIntentPlan`, H kipi).
   - Yorum yoksa model **çağrılmaz**; tur başına 2 çağrı bütçesi (0234) aşılmaz.
   - Sohbetin kendi filtreleri ezilmez; hata aramayı etkilemez.

## Ölçüm

- Birim testi: 12 mesajlık gerçekçi konuşmada model girdisi en az %40 kısa. Durum (niyet, son
  kullanıcı girdisi) korunuyor.
- Üretimde giriş token'ı `chat_turn_metric.input_tokens` ile bayrak açık/kapalı karşılaştırılır (0244).

## Reddedilen

- **Model özeti (eski mesajların modelle özetlenmesi):** ek çağrı; niyet zaten yapılandırılmış özet.
- **Sohbette canlı IntentV2 çağrısı:** üçüncü çağrı olurdu (0234 ile çelişir).
