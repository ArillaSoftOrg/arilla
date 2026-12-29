import { isLiveShoppingDisclosed } from "@arilla/core";

/**
 * Karar 0322-0324: sohbette internet ürün aramasının aydınlatması. YALNIZ `LIVE_SHOPPING_LEGAL_APPROVED=true` iken
 * görünür: metin hukuk onayından önce yayımlanmaz, özellik de onsuz üretimde açılmaz (`research-disclosure.tsx` deseni).
 * Hukuk soruları ve saklama süresi kararı: docs/legal-review/serpapi-canli-alisveris-taslak.md.
 * Saklama süresi için SAYI yazılmaz: otomatik silme işi uygulanana kadar metin yalnız mevcut davranışı anlatır.
 */
export function LiveShoppingDisclosure() {
  if (!isLiveShoppingDisclosed()) return null;
  return (
    <>
      <h3>Sohbette internet ürün araması</h3>
      <p>
        Sohbette açıkça &quot;internette de ara&quot; dediğinizde ve bu özellik size açıksa, ürün
        arama teriminiz yurt dışında (ABD) yerleşik arama hizmeti sağlayıcısı SerpApi&apos;ye
        gönderilir; SerpApi bu terimle Google Alışveriş sonuçlarını sorgular. Gönderilen yalnızca
        kişisel veri süzgecinden geçmiş ürün terimidir: adınız, e-posta adresiniz, kullanıcı
        kimliğiniz, IP adresiniz, sohbet geçmişiniz ve görselleriniz gönderilmez. Süzgeçler riski
        azaltır ancak her kişisel veriyi ayıklayacağını garanti edemez; lütfen aramalarınıza kişisel
        veya hassas bilgi yazmayın.
      </p>
      <p>
        SerpApi, arama verisini kendi gizlilik politikasına göre saklar; yayımladığı süre 31 gündür.
        Bu sonuçlar ManiCepte kataloğunun parçası değildir: veritabanımıza yazılmaz, yalnızca
        sohbetinize bağlı, en fazla 30 dakika yaşayan geçici bir oturum kaydında tutulur ve sohbeti
        ya da hesabınızı sildiğinizde silinir. Fiyatlar mağaza listesinden alınır ve doğrulanmış
        değildir; güncel fiyatı ve stoğu mağaza sayfasında kontrol edin. Sonuçların bir kısmı
        yenilenmiş ya da ikinci el ürün olabilir; bunlar kartta açıkça etiketlenir.
      </p>
      <p>
        Bir mağaza bağlantısını açtığınızda kullanıcı kimliğiniz, mağazanın alan adı, listedeki
        fiyat ve zaman bir çıkış kaydına yazılır; mağaza adresi, ürün başlığı ve arama metniniz bu
        kayda yazılmaz. Bu kayıt komisyon ya da dönüşüm kaydı değildir. Hesabınızı sildiğinizde
        kayıt sizinle ilişkisizleşir. SerpApi ile KVKK&apos;nın 9. maddesi kapsamındaki aktarım
        güvencesi ve sağlayıcının koşulları için hukuki değerlendirme sürmektedir; bu özellik
        yalnızca bu değerlendirme tamamlandıktan sonra açılır.
      </p>
    </>
  );
}
