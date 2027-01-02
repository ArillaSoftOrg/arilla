# Gizlilik beyanları (App Privacy / Data Safety) — taslak

Göndermeden önce hukuk onayı gerekir. Uygulamada analitik, reklam ya da izleme SDK'sı yoktur
(izleme: hayır; ATT istenmez).

| Veri | Toplanıyor | Hesaba bağlı | Amaç | Üçüncü taraf |
| --- | --- | --- | --- | --- |
| E-posta, ad, profil görseli (URL) | Evet (girişte) | Evet | Hesap | Google / Apple (giriş) |
| Kullanıcı kimliği | Evet | Evet | Hesap | — |
| Sohbet mesajları ve arama metni | Evet | Evet (misafir araması: hayır) | Uygulama işlevi | Google Gemini; türetilen arama sorguları: Perplexity, Linkup, SerpApi, Google Arama; metin vektörü: Jina (açık onayla) |
| Fotoğraflar | Kullanıcı eklerse | Evet | Görselle arama | Google Gemini; görsel vektörü: Jina (açık onayla) |
| Ses | Hayır (ManiCepte almaz, saklamaz) | — | Sesle yazma | Cihazın konuşma tanıma hizmeti (Google / Apple); ses o hizmetin sunucularına gidebilir |
| Mağazaya yönlendirme kaydı | Evet | Girişliyse evet | İşlev, gelir ortaklığı | Mağaza / gelir ortaklığı ağı (yönlendirmede) |
| Bakılan ürünler | İzin açıksa | Evet | Kişiselleştirme (Ayarlar → Kişisel Zekâ'dan kapatılır, silinir) | — |
| IP, cihaz/tarayıcı sınıfı | Evet | Evet | Güvenlik, hız sınırı | — |
| Rastgele cihaz oturum kimliği | Evet | Girişliyse evet | Misafir araması, mağaza çıkış kaydı | — |
| Lig ve puan kayıtları (arama, favori, karşılaştırma gibi işlemlerden) | Sunucuda lig bu hesap için açıksa (uygulamada gösterilmese de) | Evet | Lig programı (web) | — |
| 18+ beyanı | Yalnız web'de verilirse | Evet | ManiPuan (web) | — |
| Yanıt bildirimi ve destek mesajı | Gönderirse | Evet | Destek, güvenlik | — |

- Aktarım sırasında şifreli: evet (HTTPS).
- Silme: uygulamada Ayarlar → Hesabı yönet → Hesabı sil; web: https://manicepte.com/hesap-silme
- Sohbet ve ekli görsel en fazla 90 gün saklanır.

## Gizlilik politikasına eklenecek mobil bölümü (taslak)

> Mobil uygulamamız, hesabını cihazın güvenli depolamasında tutulan bir oturum anahtarıyla açar.
> Kamera yalnızca sen fotoğraf çekmek istediğinde kullanılır; galeriden yalnız seçtiğin görsel
> okunur. Mikrofon yalnızca sesle yazmayı başlattığında kullanılır; konuşman cihazının konuşma
> tanıma hizmetiyle (Google ya da Apple) metne dönüştürülür, bu hizmetin sunucularına
> gönderilebilir; ManiCepte sesini almaz ve saklamaz. Yapay zekâ ile sohbet için mesajların ve eklediğin görsel, onayınla Google'ın Gemini
> hizmetine gönderilir; ürün araştırması ve internette arama için mesajından çıkarılan kısa
> sorgular Perplexity, Linkup, SerpApi ve Google Arama hizmetlerine, arama eşleştirmesi için metin
> ve görsel Jina hizmetine gönderilebilir. Bu veriler yurt dışında işlenebilir. Uygulamada reklam
> ya da analitik yazılımı bulunmaz.
