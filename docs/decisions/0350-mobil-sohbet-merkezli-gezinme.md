# 0350 — Mobil gezinme sohbet merkezli; ayarlar ve izin yönetimi

**Karar.** Mobil uygulamada sol panel tam ekrandır: üstte sohbet arama ve kapatma, ardından
Trendler, Keşfet ve sohbet listesi ("Tümü"); altta sabit Ayarlar ikonu ve mavi "Yeni sohbet".
Kütüphane üst çubuktaki ikondan, hesap menüsü profil görselinden açılır. Ayrı bir geçmiş listesi
ekranı yoktur.

Mavi, yalnız mobil uygulamada `--verified` belirteciyle kullanılır (Yeni sohbet, açık anahtar,
kullanım çubuğu); mesaj gönderme düğmesi lime kalır. Web arayüzü değişmez.

Sohbet sahibi sohbeti yeniden adlandırabilir ve silebilir (`PATCH` / `DELETE
/api/mobile/v1/chats/:id`). Silme kalıcıdır; bağlı kayıtlar veritabanı kuralıyla birlikte gider.
Adlandırma listedeki sırayı değiştirmez. Sunucu desteğini `config.chatManage` ile bildirir;
uygulama desteklemeyen sunucuda bu seçenekleri göstermez.

Ana ekran ve sohbet aynı mesaj alanını kullanır; alan ekranın altına sabittir. Karşılama metni
yerelde üretilir (model çağrısı yok). Tanıtım yalnız ilk açılışta gösterilir.

Sesle yazma cihazın konuşma tanıma hizmetini kullanır (`expo-speech-recognition`: Android
SpeechRecognizer, iOS SFSpeechRecognizer). Ses ManiCepte sunucusuna gelmez; sunucuda model çağrısı
yoktur. Sonuç yalnız metin kutusuna yazılır, kendiliğinden gönderilmez. Mikrofon izni yalnız ilk
kullanımda, kısa bir bilgilendirmeden sonra istenir.

Ayarlar tek satırlı gruplardır: Hesap, Tercihler, Gizlilik, Destek alın. Hesap silme yalnız
"Hesabı yönet" içindedir. Yapay zekâ ve fotoğraf izinleri "Gizlilik Yardım Merkezi › Veri ve izin
yönetimi" altında görülür ve geri çekilir. Ekranlar tek okumadan (`GET me/settings`) beslenir;
destek `config.settings` ile bildirilir.

- **Bildirimler:** yalnız gerçekten gönderilenler: pazarlama e-postası izni (`marketing_email`, web
  ile aynı kayıt) ve kullanıcının etkin fiyat/stok alarmları. Anlık bildirim altyapısı yoktur.
- **Kişisel Zekâ:** web'deki "Kişiselleştirilmiş öneriler" izni (`browsing_history` +
  `personalization`). Mobil ürün sayfası, web gibi, rıza varsa bakılan ürünü kaydeder. Mobil
  Keşfet'in "Sana özel" bölümü bu kaydı da sinyal sayar (0259'a ek; web davranışı aynı) ve izin
  kapalıyken hesaplanmaz. İlgi alanları bu sinyalden okunur, elle yazılmaz.
- **Kullanım sınırları:** `chat_message` havuzunun dört penceresi, yalnız okuma.

Kullanıcı talimatı, elle seçilen favori kategori/marka ve sohbetler arası hafıza YOKTUR: tablo,
aydınlatma metni ve yorumlayıcı girdisi değişmeden bunlar için anahtar gösterilmez.

**Gerekçe.** Sohbet ana yüzeydir; geçmişe tek hareketle erişilir. Migration gerekmez.

**Reddedilen alternatif.** Silmek yerine gizlemek (`hidden_at` kolonu): kullanıcının silme
beklentisini karşılamaz ve şema değişikliği ister.
Sesi sunucuda bir modelle metne çevirmek: yeni istek yolu model çağrısı ve ses verisi işleme ister.
