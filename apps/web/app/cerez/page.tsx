import { parseGoogleAdsId, parseMetaPixelId } from "@arilla/core/ad-tags";
import { parseClarityId, parseGtmId } from "@arilla/core/gtm";
import { LegalPageLayout } from "@arilla/ui";
import type { Metadata } from "next";
import { CookiePreferencesPageForm } from "../cookie-consent-client.tsx";
import { LEGAL_EFFECTIVE_LABEL, LegalIdentityBlock } from "../legal-identity-block.tsx";
import { readConsent } from "../lib/consent.ts";
import { isGa4MeasurementActive } from "../lib/ga4.ts";
import { isUmamiTrackerActive } from "../lib/umami.ts";

export const metadata: Metadata = {
  title: "Çerez Politikası – ManiCepte",
  description:
    "ManiCepte'nin kullandığı çerezler, amaçları, süreleri ve çerez tercihlerinizi nasıl yöneteceğiniz.",
  alternates: { canonical: "/cerez" },
};

interface CookieRow {
  name: string;
  purpose: string;
  duration: string;
}

/**
 * Karar 0038: kod duzeyinde dogrulanmis TAM cerez envanteri (denetim, 26
 * Eylul 2026). Asagidakilerin hepsi birinci taraf ve kesinlikle gerekli.
 * Analitik: yalnizca GA4 etkinse (karar 0087) ve yalnizca rizayla
 * (`ANALYTICS_COOKIES`); pazarlama, piksel veya affiliate cerezi YOK. Yeni cerez eklenince once bu liste ve
 * `OPTIONAL_COOKIES` (packages/core/src/consent) guncellenir.
 *
 * Kaynaklar: lib/session-cookie.ts, proxy.ts + git/[offerId]/route.ts,
 * giris/google/route.ts, giris/apple/route.ts,
 * giris/telefon/kod-gonder/route.ts, consent-actions.ts, theme-toggle-client.tsx (0092).
 */
const NECESSARY_COOKIES: readonly CookieRow[] = [
  {
    name: "session",
    purpose:
      "Giriş yaptığınızda oturumunuzu tutar. Tarayıcıdaki betikler tarafından okunamaz (httpOnly).",
    duration: "Son kullanımdan itibaren 90 gün, girişten itibaren en fazla 180 gün",
  },
  {
    name: "session_id",
    purpose:
      "Giriş yapmasanız da atanan anonim kimlik. Girişten önceki ücretsiz arama sayısını ve günlük arama limitlerini saymak ve bir mağazaya yönlendiğinizde tıklama kaydını anonim oturuma bağlamak için kullanılır.",
    duration: "1 yıl",
  },
  {
    name: "cookie_consent",
    purpose: "Bu sayfadaki çerez tercihinizi ve tercih sürümünü hatırlar.",
    duration: "12 ay",
  },
  {
    name: "google_oauth_state",
    purpose: "Google ile girişte isteğin sahteciliğe karşı doğrulanması.",
    duration: "10 dakika",
  },
  {
    name: "apple_oauth_state, apple_oauth_nonce",
    purpose: "Apple ile girişte isteğin ve kimlik belirtecinin doğrulanması.",
    duration: "10 dakika",
  },
  {
    name: "phone_login",
    purpose: "Telefonla girişte, kod doğrulanana kadar telefon numaranızı taşır.",
    duration: "15 dakika",
  },
  {
    name: "theme",
    purpose:
      "Açık ya da koyu tema seçtiyseniz bu seçimi hatırlar (yalnızca seçim yaptığınızda yazılır).",
    duration: "1 yıl",
  },
];

/** Karar 0087: yalnızca GA4 etkinken ve yalnızca analitik rızasıyla. */
const ANALYTICS_COOKIES: readonly CookieRow[] = [
  {
    name: "_ga",
    purpose:
      "Google Analytics 4: siteyi tekrar ziyaret eden tarayıcıyı ayırt ederek ziyaretçi ve oturum sayısını ölçer. Bu sitenin alan adına yazılır; Google tarafından ManiCepte adına işlenir.",
    duration: "13 ay",
  },
  {
    name: "_ga_<ölçüm kimliği>",
    purpose: "Google Analytics 4: oturumun durumunu tutar.",
    duration: "13 ay",
  },
];

export default async function CerezPage() {
  const consent = await readConsent();
  const gtm = parseGtmId(process.env.GTM_CONTAINER_ID) !== null;
  const clarity = parseClarityId(process.env.CLARITY_PROJECT_ID) !== null;
  // Google Tag Manager kapsayıcısında GA4 etiketi çalışır (karar 0219): GA4 metni geçerlidir.
  const ga4 = isGa4MeasurementActive() || gtm;
  const umami = isUmamiTrackerActive();
  const googleAds = gtm && parseGoogleAdsId(process.env.GOOGLE_ADS_ID) !== null;
  const metaPixel = parseMetaPixelId(process.env.META_PIXEL_ID) !== null;
  const ads = googleAds || metaPixel;

  return (
    <LegalPageLayout title="Çerez Politikası" lastUpdatedLabel={LEGAL_EFFECTIVE_LABEL}>
      <section>
        <p>
          Bu politika, ManiCepte&apos;de kullanılan çerezleri ve benzeri teknolojileri açıklar.
          Çerezler, bir siteyi ziyaret ettiğinizde tarayıcınızda saklanan küçük veri dosyalarıdır.
        </p>
      </section>

      <section>
        <h2>1. Kısaca</h2>
        {ads ? (
          <p>
            ManiCepte sitenin çalışması için kesinlikle gerekli, birinci taraf çerezler kullanır.
            Analitik ölçüm araçları yalnızca analitik izninizle, reklam ölçüm araçları yalnızca
            reklam izninizle çalışır. İzin vermedikçe ikisi de çerez yazmaz.
          </p>
        ) : ga4 ? (
          <p>
            ManiCepte sitenin çalışması için kesinlikle gerekli, birinci taraf çerezler kullanır.
            Yalnızca izin verirseniz, sitenin nasıl kullanıldığını toplu olarak ölçmek için Google
            Analytics 4 çalışır. Reklam, pazarlama, sosyal medya pikseli veya affiliate izleme
            çerezi kullanmıyoruz.
          </p>
        ) : umami ? (
          <p>
            ManiCepte sitenin çalışması için kesinlikle gerekli, birinci taraf çerezler kullanır.
            Yalnızca izin verirseniz, sitenin nasıl kullanıldığını toplu olarak ölçmek için kendi
            sunucumuzda çalışan Umami çalışır. Reklam, pazarlama, sosyal medya pikseli veya
            affiliate izleme çerezi kullanmıyoruz.
          </p>
        ) : (
          <p>
            ManiCepte bugün yalnızca sitenin çalışması için kesinlikle gerekli, birinci taraf
            çerezler kullanır. Analitik, reklam, pazarlama, sosyal medya pikseli veya affiliate
            izleme çerezi kullanmıyoruz ve üçüncü taraf betik yüklemiyoruz.
          </p>
        )}
      </section>

      {gtm || clarity ? (
        <section id="olcum-araclari">
          <h2>Ölçüm araçları (üçüncü taraf)</h2>
          {gtm ? (
            <p>
              <strong>Google Tag Manager / Google Analytics 4</strong> — yalnızca analitik izninizle
              yüklenir ve ölçüm yapar; izin vermezseniz Google Analytics&apos;e hiçbir istek
              gönderilmez. Sayfa görüntülemeleri arındırılmış sayfa yolu ile gönderilir; arama
              ifadesi, sohbet kimliği ve diğer adres parametreleri gönderilmez (yalnızca kampanya ve
              reklam tıklama kimlikleri korunur).
            </p>
          ) : null}
          {clarity ? (
            <p>
              <strong>Microsoft Clarity</strong> — yalnızca analitik izninizle yüklenir; sayfa
              kullanımının oturum kaydı ve ısı haritası biçiminde incelenmesi için kullanılır. Metin
              alanları (arama kutusu, sohbet mesajı, giriş ve kayıt alanları) maskelenir. Arama ve
              sohbet sayfalarında kayıt yapılmaz. İzni geri çekerseniz kayıt durur ve Clarity
              çerezleri kapatılır.
            </p>
          ) : null}
          <p>
            <em>
              [Hukuki gözden geçirme gerekli: üçüncü taraf aktarımı, yurt dışına veri aktarımı ve
              saklama süreleri için aydınlatma metniyle birlikte değerlendirilmelidir.]
            </em>
          </p>
        </section>
      ) : null}

      <section>
        <h2>2. Çerez kategorileri</h2>
        <h3>Kesinlikle gerekli</h3>
        <p>
          Oturum, güvenlik, giriş, arama limitleri, tema ve çerez tercihinin hatırlanması için
          gereklidir. Kapatılamaz; engellenirse bazı işlevler çalışmaz.
        </p>
        <h3>İşlevsel</h3>
        <p>
          İsteğe bağlı site özelliklerini hatırlar. Şu an bu kategoride kullandığımız bir çerez yok;
          eklenirse yalnızca izninizle çalışır.
        </p>
        <h3>Analitik / performans</h3>
        {ga4 ? (
          <p>
            Sitenin kullanımını toplu olarak ölçer (ziyaretçi, oturum, görüntülenen sayfa, trafik
            kaynağı, cihaz türü ve yaklaşık konum). Bu kategoride Google Analytics 4 kullanıyoruz;
            izin vermezseniz hiç yüklenmez, izni geri çekerseniz ölçüm hemen durur ve çerezleri
            silinir. Arama ifadeleri, adres satırındaki parametreler, hesap ve sohbet bilgileri
            gönderilmez.
          </p>
        ) : umami ? (
          <p>
            Sitenin kullanımını toplu olarak ölçer (ziyaretçi, görüntülenen sayfa, sayfada kalma
            süresi aralığı, ürün sayfası ve mağaza bağlantısı tıklamaları, trafik kaynağı, cihaz
            türü, tarayıcı ve yaklaşık konum). Bu kategoride kendi sunucumuzda çalışan Umami
            kullanıyoruz; izin vermezseniz hiç yüklenmez, izni geri çekerseniz ölçüm hemen durur.
            Arama ifadeleri, adres satırındaki parametreler, hesap ve sohbet bilgileri gönderilmez.
          </p>
        ) : (
          <p>
            Sitenin kullanımını ve performansını ölçer. Şu an bu kategoride kullandığımız bir çerez
            veya araç yok; eklenirse izin vermeden yüklenmez.
          </p>
        )}
        {ga4 && umami ? (
          <p>
            Ayrıca, kendi sunucumuzda çalışan Umami ile de aynı amaçla ve yalnızca izninizle toplu
            ölçüm yaparız; arama ifadeleri, adres satırındaki kişisel parametreler, hesap ve sohbet
            bilgileri gönderilmez.
          </p>
        ) : null}
        <h3>Reklam / affiliate ölçüm</h3>
        {ads ? (
          <p>
            Reklamlarımızın işe yarayıp yaramadığını ölçer: sayfa görüntüleme ve bir mağazaya geçiş.
            {googleAds ? " Bu kategoride Google Ads kullanıyoruz (_gcl_ çerezleri, 90 gün)." : ""}
            {metaPixel ? " Meta Pixel kullanıyoruz (_fbp ve _fbc çerezleri, 90 gün)." : ""} Veriler
            Google ve Meta tarafından yurt dışında işlenebilir. Görüntülediğiniz ürün sayfasının
            adresi ve başlığı gönderilebilir; arama ifadeleri ve sohbet bilgileri gönderilmez. İzin
            vermezseniz bu araçlar hiç yüklenmez.
          </p>
        ) : (
          <p>
            Reklam ve affiliate yönlendirmelerini cihazınızda ölçer. Şu an bu kategoride
            kullandığımız bir çerez yok; eklenirse yalnızca izninizle çalışır.
          </p>
        )}
        <p>Yönlendirildiğiniz mağaza sitesi kendi çerezlerini kendi politikasına göre kullanır.</p>
      </section>

      <section>
        <h2>3. Kullandığımız çerezler</h2>
        <p>
          Aşağıdakiler birinci taraf ve kesinlikle gerekli kategorisindedir; açık rıza gerektirmez.
        </p>
        <ul>
          {NECESSARY_COOKIES.map((cookie) => (
            <li key={cookie.name}>
              <strong>{cookie.name}</strong> — {cookie.purpose} Süre: {cookie.duration}.
            </li>
          ))}
        </ul>
        {clarity ? (
          <>
            <p>Analitik kategorisi, Microsoft Clarity (yalnızca izninizle):</p>
            <ul>
              <li>
                <strong>_clck</strong> — oturum kaydında aynı tarayıcıyı ayırt eder. Süre: 1 yıl.
              </li>
              <li>
                <strong>_clsk</strong> — aynı oturumdaki sayfa görüntülemelerini birleştirir. Süre:
                1 gün.
              </li>
            </ul>
          </>
        ) : null}
        {ga4 ? (
          <>
            <p>Analitik kategorisi (yalnızca izninizle):</p>
            <ul>
              {ANALYTICS_COOKIES.map((cookie) => (
                <li key={cookie.name}>
                  <strong>{cookie.name}</strong> — {cookie.purpose} Süre: {cookie.duration}.
                </li>
              ))}
            </ul>
            {clarity ? (
              <p>
                Microsoft Clarity de yalnızca izninizle çerez yazar (ör. <strong>_clck</strong>,{" "}
                <strong>_clsk</strong>; yaklaşık 1 yıl ve 1 gün).{" "}
                <em>
                  [Hukuki gözden geçirme gerekli: çerez adları ve süreleri Microsoft belgesiyle
                  doğrulanmalıdır.]
                </em>
              </p>
            ) : null}
          </>
        ) : null}
      </section>

      <section id="tercihler">
        <h2>4. Çerez tercihleriniz</h2>
        <p>
          Zorunlu olmayan kategoriler siz açmadıkça kapalıdır. Tercihinizi bu sayfadaki formdan
          istediğiniz zaman değiştirebilir, verdiğiniz izni geri çekebilirsiniz. İzni geri çekmek
          vermek kadar kolaydır; geri çektiğiniz kategoriler sonraki işlemlerde çalıştırılmaz.
        </p>
        <CookiePreferencesPageForm consent={consent} />
      </section>

      <section>
        <h2>5. Tarayıcı ayarları</h2>
        <p>
          Çerezleri tarayıcı ayarlarınızdan da silebilir veya engelleyebilirsiniz. Kesinlikle
          gerekli çerezleri engellerseniz giriş ve arama gibi işlevler çalışmayabilir.
        </p>
      </section>

      <section>
        <h2>6. Güncellemeler ve iletişim</h2>
        <p>
          Bu politika kullandığımız teknolojiler değiştikçe güncellenir. Yeni bir kategori
          eklendiğinde tercihiniz yeniden sorulur.
        </p>
        <LegalIdentityBlock contact="privacy" entity={false} />
      </section>
    </LegalPageLayout>
  );
}
