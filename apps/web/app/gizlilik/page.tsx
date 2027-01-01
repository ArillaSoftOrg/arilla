import { parseGoogleAdsId, parseMetaPixelId } from "@arilla/core/ad-tags";
import { LegalPageLayout } from "@arilla/ui";
import type { Metadata } from "next";
import { LegalIdentityBlock, PRIVACY_NOTICE_UPDATED_LABEL } from "../legal-identity-block.tsx";
import { isGa4MeasurementActive } from "../lib/ga4.ts";
import { isUmamiTrackerActive } from "../lib/umami.ts";
import { LiveShoppingDisclosure } from "../live-shopping-disclosure.tsx";
import { ResearchDisclosure } from "../research-disclosure.tsx";

export const metadata: Metadata = {
  title: "Gizlilik Politikası – ManiCepte",
  description:
    "ManiCepte'nin hangi kişisel verileri hangi amaçla işlediği, kimlerle paylaştığı, ne kadar sakladığı ve haklarınız.",
  alternates: { canonical: "/gizlilik" },
};

/**
 * Karar 0038: docs/arilla_legal_pack/01 temel alinarak repo denetimiyle
 * (26 Eylul 2026) somutlastirildi. YALNIZCA kodda dogrulanmis veri akislari
 * ve saglayicilar yazilir; dogrulanmamis ulke, sure veya saglayici adi yok.
 * Kimlik alanlari legal-identity.ts'ten gelir. Hukukcu onayi bekleyen metin.
 *
 * Denetimde duzeltilen eski iddialar: fotograflar 30 gun gecici depoda
 * TUTULMUYOR (ham dosya hic saklanmiyor), yuz uyarisi ve urun disi fotograf
 * reddi henuz uygulanmiyor - metinden cikarildi.
 */
export default function GizlilikPage() {
  // Karar 0087: GA4 yalnızca etkinse ve rızayla; metin gerçek duruma göre.
  const ga4 = isGa4MeasurementActive();
  const umami = isUmamiTrackerActive();
  const ads =
    parseGoogleAdsId(process.env.GOOGLE_ADS_ID) !== null ||
    parseMetaPixelId(process.env.META_PIXEL_ID) !== null;
  return (
    <LegalPageLayout title="Gizlilik Politikası" lastUpdatedLabel={PRIVACY_NOTICE_UPDATED_LABEL}>
      <section>
        <h2>1. Kapsam ve veri sorumlusu</h2>
        <p>
          Bu politika, ManiCepte ürün arama, karşılaştırma ve mağazaya yönlendirme hizmeti için
          geçerlidir. Hangi kişisel verileri işlediğimizi, bunları hangi amaçlarla kullandığımızı,
          kimlerle paylaştığımızı ve haklarınızı açıklar. KVKK kapsamındaki ayrıntılı bilgilendirme
          için <a href="/kvkk-aydinlatma">KVKK Aydınlatma Metni</a>&apos;ne bakabilirsiniz.
        </p>
        <LegalIdentityBlock contact="privacy" />
      </section>

      <section>
        <h2>2. İşlediğimiz bilgiler</h2>

        <h3>2.1. Hesap ve giriş bilgileri</h3>
        <p>Hesap oluşturmak zorunlu değildir. Giriş yaptığınızda seçtiğiniz yönteme göre:</p>
        <ul>
          <li>
            <strong>Google ile giriş:</strong> Google hesabınızın benzersiz kimliği, e-posta
            adresiniz ve doğrulanma durumu, adınız ve profil fotoğrafınızın bağlantısı. Google
            erişim anahtarınızı saklamayız.
          </li>
          <li>
            <strong>Apple ile giriş:</strong> Apple hesabınızın benzersiz kimliği, Apple&apos;ın
            paylaştığı e-posta adresi (gizli yönlendirme adresi dahil) ve ilk girişte paylaşıldıysa
            adınız.
          </li>
          <li>
            <strong>E-posta bağlantısıyla giriş:</strong> e-posta adresiniz. Bağlantı tek
            kullanımlıktır; bağlantının kendisi değil yalnızca özet değeri saklanır.
          </li>
          <li>
            <strong>Telefonla giriş (sunulduğunda):</strong> telefon numaranız. Size gönderilen
            doğrulama kodu yalnızca özet değeri olarak saklanır.
          </li>
        </ul>
        <p>
          Hesabınızda ayrıca kaydettiğiniz ürünler, kurduğunuz fiyat/stok alarmları ve hesap
          ayarlarınızdaki rıza tercihleriniz tutulur. Gezinme geçmişi yalnızca bu seçeneğe açıkça
          izin verirseniz kaydedilir; varsayılan olarak kapalıdır.
        </p>

        <h3>2.2. Arama ve kullanım bilgileri</h3>
        <ul>
          <li>
            <strong>Metin aramaları:</strong> sonuç üretmek için işlenir. Aramanın normalize edilmiş
            hali, sonuçları hızlandırmak amacıyla sizinle ilişkilendirilmeden genel bir önbellekte
            tutulabilir. Arama kutusundaki tek seferlik aramalar için kullanıcıya bağlı bir geçmiş
            tutmayız; yapay zekâ sohbetleri ise aşağıda anlatıldığı gibi hesabınızda saklanır.
          </li>
          <li>
            <strong>Yapay zekâ destekli arama yorumu:</strong> Süzgeçlerden geçen arama ifadeniz,
            aradığınız ürün türü, bütçe ve özellikler gibi alışveriş niyetinizin yorumlanması için
            arama sırasında yurt dışındaki bir yapay zekâ altyapı sağlayıcısına (Google, Gemini API)
            gönderilebilir. Aynı ifade daha önce yorumlandıysa yeniden gönderilmez; sık aranan
            ifadeler ayrıca ayrı bir toplu işlemle de yorumlanabilir. Gönderilen veri; kullanıcı
            kimliği, IP ve oturum bilgilerinden arındırılmış, deterministik süzgeçlerden geçirilerek
            normalleştirilmiş arama ifadeleridir. E-posta, telefon, adres, kimlik numarası benzeri
            bilgiler ile sağlık, inanç, siyasi görüş veya cinsel hayat gibi özel nitelikli kişisel
            veri çağrıştıran ifadeleri ayıklamak için otomatik süzgeçler kullanırız; bu süzgeçler
            riski azaltır ancak arama metnine yazılan her kişisel veriyi ayıklayacağını garanti
            edemez ve gönderilen ifadeler anonim kabul edilmez. Lütfen arama kutusuna kişisel veya
            hassas bilgi yazmayın. Bu arama yorumunda yapay zekâ yalnızca aramanızı yorumlar;
            gösterilen ürünler, fiyatlar ve mağazalar ManiCepte&apos;nin kendi kataloğundan gelir.
            Dönen yorum yalnızca kategori, bütçe ve filtre seçimi olarak saklanır ve aynı arama için
            yeniden kullanılabilir.
          </li>
          <li>
            <strong>Yapay zekâ sohbeti (web ve mobil):</strong> yazdığınız mesajlar ve verilen
            yanıtlar, devam edebilmeniz için hesabınıza bağlı olarak en fazla 90 gün saklanır. Yanıt
            üretmek için mesajlarınız ve sohbetin ilgili bölümü Google&apos;ın Gemini hizmetine
            gönderilir. Ürün araştırması, internette ürün araması ve ikinci el ilan aramasında
            mesajınızdan çıkarılan kısa arama sorguları Perplexity, Linkup, SerpApi ve Google Arama
            hizmetlerine; eşleştirme için metin ve görsel Jina AI hizmetine gönderilebilir. Yanıtlar
            hata içerebilir.
          </li>
          <li>
            <strong>Yanıt bildirme:</strong> bir yapay zekâ yanıtını bildirdiğinizde o yanıtta
            gördüğünüz içerik ve yazdığınız açıklama inceleme için kaydedilir.
          </li>
          <li>
            <strong>Ürün bağlantısıyla arama:</strong> yapıştırdığınız bağlantı, anonim oturum
            kimliğiniz (giriş yaptıysanız hesabınız) ile birlikte kaydedilir ve sunucularımız
            bağlantıdaki sayfayı ürün bilgisi için ziyaret eder.
          </li>
          <li>
            <strong>Fotoğrafla arama:</strong> yüklediğiniz fotoğraf (JPEG, PNG veya WebP, en fazla
            4 MB) bellekte işlenir ve diske veya dosya deposuna kaydedilmez. İşlenen görsel, sayısal
            temsilinin (embedding) üretilmesi için aşağıda belirtilen yapay zekâ sağlayıcısına
            gönderilir. Kalıcı olarak yalnızca bu sayısal temsil ile tekrar işlemeyi önleyen bir
            özet değeri (hash) saklanır; bunlardan fotoğrafın kendisi geri üretilemez. Lütfen
            kişisel veya başka kişileri gösteren fotoğraflar yüklemeyin.
          </li>
          <li>
            <strong>Sohbette fotoğraf:</strong> sohbete fotoğraf eklemek için önce açık rızanız
            istenir; rıza vermezseniz fotoğraf işlenmez ve sohbete metinle devam edebilirsiniz. Rıza
            verdiğinizde fotoğraf sunucularımızda küçültülür, konum gibi üst bilgileri silinir ve
            sohbetinizle birlikte veritabanımızda saklanır; yalnızca siz görebilirsiniz. Aradığınız
            ürünü anlamak için fotoğraf, mesajınızla birlikte aşağıda belirtilen yapay zekâ
            sağlayıcısına (Google, Gemini API) gönderilir. Fotoğraf ve sohbet, son kullanımdan
            itibaren en fazla 90 gün sonra ya da hesabınızı sildiğinizde silinir. İzninizi Hesabım
            &gt; Gizlilik tercihleri sayfasından istediğiniz zaman geri çekebilirsiniz; geri çekmek
            yeni fotoğraf eklemenizi durdurur. Kimlik, kart, adres gibi kişisel bilgi içeren veya
            başka kişileri gösteren fotoğraf yüklemeyin.
          </li>
          <li>
            <strong>Mağazaya yönlendirme:</strong> bir mağaza bağlantısına tıkladığınızda hangi
            teklife, hangi yüzeyden, hangi anonim oturumdan ve tıklama anındaki fiyatla gidildiği
            kaydedilir. Bu kayıtta IP adresi ve tarayıcı bilgisi tutulmaz.
          </li>
          <li>
            <strong>Kullanım sınırları:</strong> görsel ve bağlantı aramalarındaki günlük limitler
            ile girişten önceki ücretsiz arama sayısı, anonim oturum kimliğiniz veya hesabınız
            üzerinden sayılır.
          </li>
        </ul>

        <h3>2.3. Mobil uygulama</h3>
        <p>
          Mobil uygulama oturum anahtarınızı ve rastgele bir cihaz oturum kimliğini cihazın güvenli
          deposunda tutar. Kamera yalnızca fotoğraf çekmek istediğinizde kullanılır; galeriden
          yalnız seçtiğiniz görsel okunur. Mikrofon yalnızca sesle yazmayı başlattığınızda
          kullanılır; konuşmanız cihazınızın konuşma tanıma hizmetiyle (Google ya da Apple) metne
          dönüştürülür ve bu hizmetin sunucularına gönderilebilir; ManiCepte sesinizi almaz ve
          saklamaz. Uygulamada reklam ya da analitik yazılımı yoktur.
        </p>

        <h3>2.4. ManiPuan ve lig</h3>
        <p>
          ManiPuan&apos;a katılırsanız 18 yaş üstü beyanınız, puan hareketleriniz, ödül
          kullanımlarınız ve davet ilişkiniz hesabınıza bağlı olarak tutulur.
        </p>

        <h3>2.5. Teknik ve güvenlik bilgileri</h3>
        <ul>
          <li>
            Giriş yaptığınızda oturum kaydına IP adresiniz ve tarayıcı bilginiz eklenir. Giriş
            bağlantısı veya kod talebinde, rıza tercihi kaydında da IP adresi tutulur.
          </li>
          <li>
            Kötüye kullanımı önlemek için giriş denemeleri IP adresinizin ve e-posta adresinizin
            özet değerleri üzerinden kısa süreli sayılır.
          </li>
          <li>
            Barındırma sağlayıcımızın sunucu kayıtları, isteklerin IP adresini ve teknik bilgilerini
            içerebilir.
          </li>
          <li>Hata kayıtlarına e-posta, telefon numarası veya giriş anahtarı yazılmaz.</li>
        </ul>

        <h3>2.6. Destek yazışmaları</h3>
        <p>Bize e-posta ile yazdığınızda mesajınız ve e-posta adresiniz işlenir.</p>
        <p>
          Geri bildirim formunu kullandığınızda seçtiğiniz tür, başlık, açıklama ve önem seviyesi
          işlenir. Giriş yapmışsanız geri bildirim hesabınızla ve hesabınızdaki e-posta adresiyle
          ilişkilendirilir; giriş yapmadıysanız e-posta adresi yalnızca siz bırakırsanız kaydedilir.
          Kötüye kullanımı önlemek için gönderimler IP adresinizin özet değeri üzerinden kısa süreli
          sayılır. Hesabınızı silerseniz hesabınızla gönderdiğiniz geri bildirimler de silinir.
        </p>
        <p>
          İletişim formunu kullandığınızda adınız, e-posta adresiniz, seçtiğiniz konu, başlık ve
          mesajınız talebinizi yanıtlamak için işlenir. Giriş yapmışsanız mesajınız hesabınızla
          ilişkilendirilir. Kötüye kullanımı önlemek için gönderimler, geri bildirim formuyla aynı
          şekilde IP adresinizin özet değeri üzerinden kısa süreli sayılır. Hesabınızı silerseniz
          hesabınızla gönderdiğiniz mesajlar da silinir.
        </p>

        <h3>2.7. Anket ve form yanıtları</h3>
        <p>
          Yayınladığımız anket ve formlara (örneğin erken erişim sonrası “Seni biraz daha tanıyalım”
          formu) verdiğiniz yanıtlar işlenir: seçtiğiniz seçenekler ve yazdığınız metin cevapları.
          Giriş yaparak yanıtladıysanız yanıt hesabınızla ilişkilendirilir; herkese açık bir formu
          giriş yapmadan yanıtladıysanız yanıt hesabınızla ilişkilendirilmez ve IP adresiniz
          saklanmaz. Kötüye kullanımı önlemek için gönderimler IP adresinizin özet değeri üzerinden
          kısa süreli sayılır. Formlar isteğe bağlı sorular içerebilir; “Şimdilik geç” dediğinizde
          yalnızca bu tercihiniz kaydedilir. Yanıtları yalnızca yetkili yöneticilerimiz görür ve
          ürünü geliştirmek için toplu olarak değerlendiririz. Hesabınızı silerseniz hesabınızla
          verdiğiniz yanıtlar da silinir.
        </p>

        <ResearchDisclosure />
        <LiveShoppingDisclosure />
      </section>

      <section>
        <h2>3. Bilgileri hangi amaçlarla kullanıyoruz</h2>
        <ul>
          <li>Arama, ürün karşılaştırma ve mağazaya yönlendirme hizmetini sunmak.</li>
          <li>Hesabınızı açmak, oturumunuzu ve hesap güvenliğini sağlamak.</li>
          <li>Kaydettiğiniz ürünleri göstermek ve alarm e-postalarını göndermek.</li>
          <li>Arama limitlerini ve kötüye kullanım önleme mekanizmalarını işletmek.</li>
          <li>Teknik sorunları tespit etmek ve hizmeti iyileştirmek.</li>
          <li>
            Arama ifadelerinin ürün kategorisi ve filtrelerle eşleştirilmesini iyileştirmek (yapay
            zekâ destekli kategori yorumu).
          </li>
          <li>
            Mağazalara yapılan yönlendirmeleri kayıt altına almak; affiliate programları
            etkinleştirildiğinde komisyon ilişkilendirmesi ve mutabakatı yapmak.
          </li>
          <li>Destek taleplerinize yanıt vermek.</li>
          <li>
            Hukuki yükümlülükleri yerine getirmek ve hakların korunması için gerekli kayıtları
            tutmak.
          </li>
        </ul>
        {ga4 ? (
          <p>
            Yalnızca açık izninizle (analitik çerezleri), sitenin nasıl kullanıldığını toplu olarak
            ölçmek için Google Analytics 4 kullanırız. İzninizi Çerez Tercihleri&apos;nden
            istediğiniz zaman geri çekebilirsiniz; ölçüm hemen durur.
          </p>
        ) : umami ? (
          <p>
            Yalnızca açık izninizle (analitik çerezleri), sitenin nasıl kullanıldığını toplu olarak
            ölçmek için kendi sunucumuzda çalışan Umami kullanırız. İzninizi Çerez
            Tercihleri&apos;nden istediğiniz zaman geri çekebilirsiniz; ölçüm hemen durur.
          </p>
        ) : (
          <p>
            Şu anda analitik, reklam veya pazarlama ölçümü yapan bir araç kullanmıyoruz. Böyle bir
            araç eklenirse yalnızca açık izninizle çalıştırılır.
          </p>
        )}
        {ga4 && umami ? (
          <p>
            Ayrıca, kendi sunucumuzda çalışan Umami ile de aynı amaçla ve yalnızca izninizle toplu
            ölçüm yaparız; arama ifadeleri, adres satırındaki kişisel parametreler, hesap ve sohbet
            bilgileri gönderilmez.
          </p>
        ) : null}
        {ads ? (
          <p>
            Yalnızca açık izninizle (reklam çerezleri), reklamlarımızın etkisini ölçmek için Google
            Ads ve Meta araçlarını kullanırız. Sayfa görüntüleme ve mağazaya geçiş bilgisi ile
            tarayıcınıza ait teknik veriler Google ve Meta&apos;ya, yurt dışına aktarılabilir. Arama
            ifadeleri, sohbet ve hesap bilgileri gönderilmez.
          </p>
        ) : (
          <p>Şu anda reklam veya pazarlama ölçümü yapan bir araç kullanmıyoruz.</p>
        )}
      </section>

      <section>
        <h2>4. Hukuki sebepler</h2>
        <p>Kişisel verileriniz, somut işleme faaliyetine göre şu hukuki sebeplere dayanır:</p>
        <ul>
          <li>
            Hizmetin sunulması, yani bir sözleşmenin kurulması veya ifası için gerekli olması.
          </li>
          <li>Hukuki yükümlülüklerimizin yerine getirilmesi.</li>
          <li>Bir hakkın tesisi, kullanılması veya korunması.</li>
          <li>
            Temel hak ve özgürlüklerinize zarar vermemek kaydıyla meşru menfaatimiz (KVKK m.5/2-f;
            ör. güvenlik ve kötüye kullanımı önleme, arama ifadelerinin ürün kategorisi ve
            filtrelerle eşleştirilmesinin iyileştirilmesi).
          </li>
          <li>
            Kanunen gerektiği hallerde açık rızanız (ör. gezinme geçmişi, pazarlama e-postası,
            zorunlu olmayan çerezler).
          </li>
        </ul>
      </section>

      <section>
        <h2>5. Bilgilerin paylaşılması</h2>
        <p>Kişisel veriler yalnızca gerekli olduğu ölçüde şu alıcılarla paylaşılır:</p>
        <ul>
          <li>
            <strong>Hostinger</strong> — web sitesi ve veritabanının çalıştığı sunucunun
            barındırılması.
          </li>
          <li>
            <strong>Cloudflare</strong> — sitenin ağ trafiğinin iletilmesi ve korunması; dosya ve
            veritabanı yedeği depolama (R2).
          </li>
          <li>
            <strong>Önbellek ve kuyruk (Redis) hizmet sağlayıcısı</strong> — oturum ve limit
            sayaçları.
          </li>
          <li>
            <strong>Jina AI GmbH</strong> — arama metninin ve yüklediğiniz görselin sayısal
            temsilinin üretilmesi.
          </li>
          <li>
            <strong>Perplexity, Linkup, SerpApi ve Google Arama</strong> — ürün araştırması ve
            internette arama özelliklerinde, mesajınızdan çıkarılan kısa arama sorguları. Adınız,
            e-posta adresiniz, kullanıcı kimliğiniz ve görsel dosyanız gönderilmez.
          </li>
          <li>
            <strong>Google ve Apple</strong> — yalnızca bu yöntemlerle giriş yapmayı seçtiğinizde,
            kimlik doğrulama için.
          </li>
          <li>
            <strong>Google (Gemini API)</strong> — yurt dışında yerleşik yapay zekâ altyapı
            sağlayıcısı; arama sırasında alışveriş niyetinin yorumlanması için yalnızca kullanıcı
            kimliği, IP ve oturum bilgilerinden arındırılmış, deterministik süzgeçlerden geçirilerek
            normalleştirilmiş arama ifadeleri. Google, ücretli hizmet koşulları gereği bu içeriği
            kendi ürünlerini geliştirmek için kullanmaz ve istekler etkileşimin Google tarafında
            saklanmamasını isteyen ayarla gönderilir; ancak Google, güvenlik ve kötüye kullanımın
            tespiti amacıyla ilgili kayıtları kendi koşullarında belirtilen sınırlı bir süre
            tutabilir. Sohbette fotoğraf eklemeyi seçtiyseniz, fotoğrafınız ve mesajınız da bu
            sağlayıcıya gönderilir; bu içerik için Google&apos;ın saklama ve kullanım koşulları
            kendi hizmet şartlarında belirtilen şekildedir.
          </li>
          {ga4 ? (
            <li>
              <strong>Google (Google Analytics 4)</strong> — yalnızca analitik çerezlerine izin
              verdiyseniz; sitenin toplu kullanım ölçümü için arındırılmış sayfa yolu, trafik
              kaynağı, cihaz ve tarayıcı bilgisi ile çerez tanımlayıcısı. Arama ifadeleri, adres
              parametreleri, hesap ve sohbet bilgileri gönderilmez.
            </li>
          ) : null}
          <li>
            <strong>E-posta gönderim hizmeti sağlayıcısı</strong> — giriş bağlantısı ve alarm
            e-postalarının iletilmesi.
          </li>
          <li>
            <strong>SMS hizmet sağlayıcısı</strong> — telefonla giriş sunulduğunda doğrulama kodunun
            iletilmesi.
          </li>
          <li>
            <strong>Mağazalar ve affiliate ağları</strong> — bir mağaza bağlantısına tıkladığınızda
            o mağazanın sitesine yönlendirilirsiniz. Affiliate programları etkinleştirildiğinde
            bağlantıya yönlendirmenin ManiCepte&apos;den geldiğini gösteren teknik parametreler
            eklenebilir. Ayrıntılar <a href="/affiliate-aciklamasi">Affiliate Açıklaması</a>
            &apos;nda.
          </li>
          <li>Kanunen yetkili kamu kurum ve kuruluşları.</li>
        </ul>
        <p>Kişisel verilerinizi satmayız.</p>
      </section>

      <section>
        <h2>6. Yurt dışına veri aktarımı</h2>
        <p>
          Yukarıdaki hizmet sağlayıcıların bir kısmının sunucuları Türkiye dışındadır; bu nedenle
          kişisel verileriniz yurt dışına aktarılabilir. Örneğin fotoğrafla aramada görseliniz
          Almanya merkezli Jina AI GmbH&apos;ye gönderilir. Aktarımlar 6698 sayılı Kanun&apos;da
          öngörülen aktarım mekanizmalarına dayanılarak yapılır; aşağıdaki istisna saklıdır.
        </p>
        <p>
          Arama hizmeti sağlayıcıları Perplexity, Linkup ve SerpApi ile KVKK&apos;nın 9. maddesi
          kapsamında bir aktarım sözleşmesi henüz imzalanmamıştır. Bu sağlayıcılar sorguları kendi
          koşullarına göre saklayabilir; Linkup&apos;ın koşulları sorguları hizmetini geliştirmek ve
          model eğitmek için kullanmasına izin verir. Aramalarınıza kişisel veri yazmayın.
        </p>
        <p>
          Arama ifadelerinin yapay zekâ ile kategori yorumu için Google&apos;a gönderilen veriler,
          Google&apos;ın tesislerinin bulunduğu ülkelerde işlenebilir. Bu aktarım, KVKK&apos;nın 9.
          maddesi kapsamında Google ile imzalanan aktarım sözleşmesine (uygun güvence) dayanılarak
          yapılır.
        </p>
        <p>
          Sohbete eklediğiniz fotoğraf ve mesajınız, yalnızca fotoğraf eklemek için verdiğiniz açık
          rızanıza dayanılarak Google&apos;a gönderilir ve Google&apos;ın tesislerinin bulunduğu
          ülkelerde işlenebilir. Rızanızı geri çekmeniz yeni aktarımı durdurur.
        </p>
        {ga4 ? (
          <p>
            Analitik çerezlerine izin verdiğinizde Google Analytics 4 ile toplanan ölçüm verileri
            Google&apos;ın yurt dışındaki tesislerinde işlenir. Bu aktarım yalnızca açık izninize
            dayanır; izni geri çekmeniz yeni aktarımı durdurur.
          </p>
        ) : null}
      </section>

      <section>
        <h2>7. Çerezler</h2>
        <p>
          Yalnızca sitenin çalışması için gerekli, birinci taraf çerezler kullanıyoruz. Zorunlu
          olmayan çerez ve benzeri teknolojiler yalnızca izin verdiğiniz kategoriler için
          çalıştırılır. Tercihlerinizi <a href="/cerez#tercihler">Çerez Politikası</a> içindeki
          tercih alanından istediğiniz zaman değiştirebilirsiniz.
        </p>
      </section>

      <section>
        <h2>8. Saklama süreleri</h2>
        <p>
          Kişisel veriler, işleme amacı için gerekli süre boyunca veya mevzuatın öngördüğü daha uzun
          süre varsa o süre boyunca saklanır. Bugün uygulanan somut süreler:
        </p>
        <ul>
          <li>Giriş bağlantısı: 15 dakika geçerlidir, tek kullanımlıktır.</li>
          <li>Telefon doğrulama kodu: 10 dakika geçerlidir.</li>
          <li>Oturum: en fazla 90 gün.</li>
          <li>
            Giriş denemesi sayaçları: en fazla 1 saat. Günlük arama limiti sayaçları: 24 saat.
          </li>
          <li>
            Arama ifadelerinin yapay zekâ ile üretilen kategori yorumları: en fazla 90 gün; süre
            dolunca otomatik olarak silinir.
          </li>
          <li>
            Sohbetler ve sohbete eklenen fotoğraflar: son kullanımdan itibaren en fazla 90 gün; süre
            dolunca otomatik olarak silinir. Hesap silindiğinde hemen silinir.
          </li>
          <li>
            Hesap verileri, kayıtlı ürünler ve alarmlar: hesabınızı silene kadar. Hesap silindiğinde
            bu veriler, oturumlarınız, giriş kimlikleriniz ve rıza kayıtlarınız silinir.
          </li>
          <li>
            Tıklama, bağlantı araması, fotoğraf araması ve maliyet kayıtları: hesap silindiğinde
            hesabınızla bağlantısı kaldırılır; komisyon mutabakatı, muhasebe ve hukuki yükümlülükler
            için gerekli süre boyunca anonim oturum kimliğiyle saklanabilir.
          </li>
        </ul>
        <p>Çerezlerin süreleri Çerez Politikası&apos;nda ayrıca listelenir.</p>
      </section>

      <section>
        <h2>9. Veri güvenliği</h2>
        <p>
          Oturum anahtarları, giriş bağlantıları ve doğrulama kodları veritabanında yalnızca özet
          değerleri olarak saklanır. Bağlantılar şifreli iletilir, erişim yetkilerle
          sınırlandırılır. Hiçbir internet tabanlı sistem mutlak güvenlik garantisi veremez.
        </p>
      </section>

      <section>
        <h2>10. Haklarınız</h2>
        <p>
          6698 sayılı Kanun&apos;un 11. maddesi kapsamındaki haklarınız{" "}
          <a href="/kvkk-aydinlatma">KVKK Aydınlatma Metni</a>&apos;nde listelenir. Giriş
          yaptıysanız Hesap sayfanızdan doğrudan:
        </p>
        <ul>
          <li>hakkınızdaki verileri JSON dosyası olarak indirebilir,</li>
          <li>gezinme geçmişinizi silebilir,</li>
          <li>rıza tercihlerinizi değiştirebilir,</li>
          <li>hesabınızı kalıcı olarak silebilirsiniz.</li>
        </ul>
        <p>Diğer talepleriniz için aşağıdaki gizlilik adresine yazabilirsiniz.</p>
      </section>

      <section>
        <h2>11. Çocukların gizliliği</h2>
        <p>
          ManiCepte 13 yaş ve üzeri içindir. 13–17 yaşındaysanız hizmeti veli veya vasinizin izniyle
          kullanabilirsiniz. ManiPuan 18 yaş ve üzeri içindir. 13 yaşından küçüklerin verisini
          bilerek işlemeyiz. Yaş doğrulaması yapmayız. Veli veya vasiler, çocuğa ait hesap ve
          verilerin silinmesini aşağıdaki gizlilik adresinden isteyebilir.
        </p>
      </section>

      <section>
        <h2>12. Üçüncü taraf siteleri</h2>
        <p>
          Yönlendirildiğiniz mağaza sitelerinin içerikleri ve gizlilik uygulamaları
          ManiCepte&apos;nin kontrolünde değildir. Lütfen o sitelerin kendi politikalarını
          inceleyin.
        </p>
      </section>

      <section>
        <h2>13. Değişiklikler</h2>
        <p>
          Bu politika hizmet veya mevzuat değiştikçe güncellenebilir. Güncel sürüm ve yürürlük
          tarihi bu sayfada yayımlanır.
        </p>
      </section>

      <section>
        <h2>14. İletişim</h2>
        <LegalIdentityBlock contact="both" entity={false} />
      </section>
    </LegalPageLayout>
  );
}
