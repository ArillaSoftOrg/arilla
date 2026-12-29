import type { Metadata, Viewport } from "next";
import { type ReactNode, Suspense } from "react";
import { preload } from "react-dom";
import "./globals.css";
import { isProductOpen, readAppUrl, serializeJsonLd } from "@arilla/core";
import { parseGoogleAdsId, parseGoogleAdsLabel, parseMetaPixelId } from "@arilla/core/ad-tags";
import { isConsentAllowed } from "@arilla/core/cookie-consent";
import { parseMeasurementId } from "@arilla/core/ga4-measurement";
import {
  consentBootstrapScript,
  gtmLoadsBeforeConsent,
  gtmSnippet,
  parseClarityId,
  parseGtmId,
} from "@arilla/core/gtm";
import { GoogleAdsClient, MetaPixelClient } from "./ad-tags-client.tsx";
import { ConsentGate, ConsentProvider } from "./cookie-consent-client.tsx";
import { Ga4Client } from "./ga4-client.tsx";
import { ClarityClient, GtmConsentSync, GtmLateLoader } from "./gtm-client.tsx";
import { readConsent } from "./lib/consent.ts";
import { siteJsonLd } from "./lib/site-json-ld.ts";
import { readThemePreference } from "./lib/theme-cookie.ts";
import { umamiTracker } from "./lib/umami.ts";
import { configuredSocialLinks, SITE_BRAND } from "./site-config.ts";
import { SystemStatusClient } from "./system-status-client.tsx";
import { UmamiClient } from "./umami-client.tsx";

/**
 * D6: `generateMetadata`'daki göreli `alternates.canonical` bu köke göre
 * çözülür. `APP_URL` yoksa metadataBase atlanır - diğer modüllerdeki gibi
 * burada da fırlatmak, kök layout her istekte yüklendiği için tüm siteyi
 * düşürürdü; canonical linkin eksik kalması tek sayfalık bir SEO kusuru.
 */
const appUrl = readAppUrl();

/** docs/copy.md `home.tagline` - sahte slogan/sayi yok. */
const SITE_DESCRIPTION = "Bir ürün bul, aynısını veya benzerini farklı mağazalarda karşılaştır.";

/**
 * Faz 7: kok Open Graph varsayilanlari. Kendi `openGraph` alanini tanimlamayan
 * sayfalar bunu miras alir. OG gorseli bilerek yok - next/og'un gomulu fontu
 * Turkce glifleri kapsamiyor ve eksik glifi Google Fonts'tan cekiyor (karar
 * 0009 ihlali); repo fontu woff2, next/og desteklemiyor.
 */
export const metadata: Metadata = {
  ...(appUrl ? { metadataBase: new URL(appUrl) } : {}),
  title: SITE_BRAND,
  description: SITE_DESCRIPTION,
  openGraph: {
    siteName: SITE_BRAND,
    locale: "tr_TR",
    type: "website",
    title: SITE_BRAND,
    description: SITE_DESCRIPTION,
  },
  // Affiliate ağı site doğrulamaları; tüm sayfalarda <head> içinde render olur.
  other: {
    "Takeads-verification": "b2908a43-37a8-49ce-b4ac-6c1475c45716",
    "mitgo-verification": "b207158b-022a-4c3c-bba5-65c7f99986e3",
    "impact-site-verification": "3110aa24-cc68-4fe8-a8d5-008958aa486b",
  },
};

export const viewport: Viewport = {
  // Iki tema da ilk gunden tanimli; belirtecler packages/ui/src/tokens.css'te.
  colorScheme: "light dark",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Karar 0038: tercih sunucuda okunur; banner ilk HTML'de gelir, yanip sonmez.
  // Tek degisken font her sayfada gerekir; CSS ayrisinca kesfedilmesini
  // beklemeden ilk HTML'de preload edilir (ayni kokenli, CDN yok - karar 0009).
  preload("/fonts/IBMPlexSansVar-Roman.woff2", {
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  });
  const consent = await readConsent();
  // Karar 0087: kimlik çalışma anında sunucudan; geçersiz/yoksa GA4 hiç yok.
  const ga4Id = parseMeasurementId(process.env.GA4_MEASUREMENT_ID);
  // Karar 0219: GTM kapsayıcısı ve Clarity projesi çalışma anında sunucudan; geçersiz/yoksa hiç yok.
  const gtmId = parseGtmId(process.env.GTM_CONTAINER_ID);
  const clarityId = parseClarityId(process.env.CLARITY_PROJECT_ID);
  const gtmEarly = gtmLoadsBeforeConsent(process.env.GTM_LOAD_BEFORE_CONSENT);
  const analyticsGranted = isConsentAllowed(consent, "analytics");
  // Karar 0337: reklam etiketleri yalnızca pazarlama rızasıyla. Google Ads, rıza
  // varsayılanını basan GTM olmadan yüklenmez.
  const marketingGranted = isConsentAllowed(consent, "marketing");
  const googleAdsId = gtmId ? parseGoogleAdsId(process.env.GOOGLE_ADS_ID) : null;
  const googleAdsLabel = parseGoogleAdsLabel(process.env.GOOGLE_ADS_CONVERSION_LABEL);
  const metaPixelId = parseMetaPixelId(process.env.META_PIXEL_ID);
  // GTM varsa GA4 etiketi GTM içindedir: doğrudan gtag yüklenmez (çift sayım yok).
  const directGa4Id = gtmId ? null : ga4Id;
  // Karar 0116: kök adres ve web sitesi kimliği çalışma anında sunucudan; yoksa Umami hiç yok.
  const umami = umamiTracker();
  // Karar 0092: elle secilen tema ilk HTML'de; yoksa cihaz tercihi (titreme yok).
  const theme = await readThemePreference();
  const orgJsonLd = siteJsonLd({
    siteUrl: appUrl,
    brand: SITE_BRAND,
    description: SITE_DESCRIPTION,
    sameAs: configuredSocialLinks().map((link) => link.href),
    searchOpen: isProductOpen(),
  });

  return (
    <html lang="tr" data-theme={theme ?? undefined}>
      {gtmId ? (
        <head>
          {/* Karar 0219: Consent Mode v2 varsayılanı GTM'den ÖNCE; /yonetim'de GTM yok. */}
          <script
            // biome-ignore lint/security/noDangerouslySetInnerHtml: yalnızca sabit değerler ve doğrulanmış kimlik.
            dangerouslySetInnerHTML={{
              __html: `${consentBootstrapScript(analyticsGranted, marketingGranted)}${gtmEarly ? `if(location.pathname.indexOf("/yonetim")!==0){${gtmSnippet(gtmId)}}` : ""}`,
            }}
          />
        </head>
      ) : null}
      <body>
        {gtmId && gtmEarly ? (
          <noscript>
            <iframe
              title="Google Tag Manager"
              src={`https://www.googletagmanager.com/ns.html?id=${gtmId}`}
              height="0"
              width="0"
              style={{ display: "none", visibility: "hidden" }}
            />
          </noscript>
        ) : null}
        {orgJsonLd ? (
          <script
            type="application/ld+json"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: sabit site verisi; serializeJsonLd </script> kaçışını engeller.
            dangerouslySetInnerHTML={{ __html: serializeJsonLd(orgJsonLd) }}
          />
        ) : null}
        <ConsentProvider consent={consent}>
          <SystemStatusClient />
          {children}
          {gtmId ? (
            <GtmConsentSync
              analyticsGranted={analyticsGranted}
              marketingGranted={marketingGranted}
            />
          ) : null}
          {googleAdsId ? (
            <ConsentGate category="marketing">
              <GoogleAdsClient adsId={googleAdsId} label={googleAdsLabel} />
            </ConsentGate>
          ) : null}
          {metaPixelId ? (
            <ConsentGate category="marketing">
              <MetaPixelClient pixelId={metaPixelId} />
            </ConsentGate>
          ) : null}
          {gtmId && !gtmEarly ? (
            <ConsentGate category="analytics">
              <GtmLateLoader gtmId={gtmId} />
            </ConsentGate>
          ) : null}
          {clarityId ? (
            <ConsentGate category="analytics">
              <ClarityClient projectId={clarityId} />
            </ConsentGate>
          ) : null}
          {directGa4Id ? (
            <ConsentGate category="analytics">
              <Suspense fallback={null}>
                <Ga4Client measurementId={directGa4Id} />
              </Suspense>
            </ConsentGate>
          ) : null}
          {umami ? (
            <ConsentGate category="analytics">
              <Suspense fallback={null}>
                <UmamiClient scriptUrl={umami.scriptUrl} websiteId={umami.websiteId} />
              </Suspense>
            </ConsentGate>
          ) : null}
        </ConsentProvider>
      </body>
    </html>
  );
}
