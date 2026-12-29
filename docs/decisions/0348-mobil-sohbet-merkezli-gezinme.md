# 0348 — Mobil gezinme sohbet merkezli; sohbet adlandırma ve silme

**Karar.** Mobil uygulamada sol çekmece yalnız Yeni sohbet, Trendler, Keşfet ve sohbet listesini
taşır. Kütüphane üst çubuktaki ikondan, hesap menüsü profil görselinden açılır; Ayarlar hesap
menüsünün içindedir. Ayrı bir "Sohbet geçmişi" ekranı yoktur.

Sohbet sahibi sohbeti yeniden adlandırabilir ve silebilir (`PATCH` / `DELETE
/api/mobile/v1/chats/:id`). Silme kalıcıdır; bağlı kayıtlar veritabanı kuralıyla birlikte gider.
Adlandırma listedeki sırayı değiştirmez. Sunucu desteğini `config.chatManage` ile bildirir;
uygulama desteklemeyen sunucuda bu seçenekleri göstermez.

**Gerekçe.** Sohbet ana yüzeydir; geçmişe tek hareketle erişilir. Migration gerekmez.

**Reddedilen alternatif.** Silmek yerine gizlemek (`hidden_at` kolonu): kullanıcının silme
beklentisini karşılamaz ve şema değişikliği ister.
