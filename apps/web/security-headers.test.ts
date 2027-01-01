import { describe, expect, it } from "vitest";
import {
  contentSecurityPolicy,
  securityHeaderOptionsFromEnv,
  securityHeaderRoutes,
  securityHeaders,
} from "./security-headers.ts";

const PROD = { development: false, production: true };
const DEV = { development: true, production: false };

function directive(csp: string, name: string): string[] | undefined {
  const part = csp.split("; ").find((p) => p.startsWith(`${name} `) || p === name);
  return part?.split(" ").slice(1);
}

function header(list: { key: string; value: string }[], key: string): string | undefined {
  return list.find((h) => h.key === key)?.value;
}

describe("güvenlik başlıkları", () => {
  it("üretim: CSP, çerçeve yasağı, nosniff, referrer, permissions, HSTS", () => {
    const headers = securityHeaders(PROD);
    expect(header(headers, "X-Frame-Options")).toBe("DENY");
    expect(header(headers, "X-Content-Type-Options")).toBe("nosniff");
    expect(header(headers, "Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(header(headers, "Permissions-Policy")).toContain("camera=()");
    expect(header(headers, "Strict-Transport-Security")).toBe("max-age=31536000");

    const csp = header(headers, "Content-Security-Policy") ?? "";
    expect(directive(csp, "frame-ancestors")).toEqual(["'none'"]);
    expect(directive(csp, "object-src")).toEqual(["'none'"]);
    expect(directive(csp, "base-uri")).toEqual(["'self'"]);
    expect(directive(csp, "default-src")).toEqual(["'self'"]);
    expect(csp).toContain("upgrade-insecure-requests");
  });

  it("üretimde eval ve üçüncü taraf betik/font kaynağı yok", () => {
    const csp = contentSecurityPolicy(PROD);
    expect(csp).not.toContain("'unsafe-eval'");
    expect(directive(csp, "script-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(directive(csp, "font-src")).toEqual(["'self'"]);
    expect(directive(csp, "connect-src")).toEqual(["'self'"]);
    // Joker kaynak yok (görsel hariç: mağaza görselleri https).
    for (const name of ["default-src", "script-src", "style-src", "connect-src", "frame-src"]) {
      expect(directive(csp, name)).not.toContain("*");
      expect(directive(csp, name)).not.toContain("https:");
    }
  });

  it("Google ve Apple girişi form-action'da izinli", () => {
    const formAction = directive(contentSecurityPolicy(PROD), "form-action");
    expect(formAction).toContain("'self'");
    expect(formAction).toContain("https://accounts.google.com");
    expect(formAction).toContain("https://appleid.apple.com");
  });

  it("geliştirme: HSTS yok, eval ve HMR websocket var", () => {
    const headers = securityHeaders(DEV);
    expect(header(headers, "Strict-Transport-Security")).toBeUndefined();
    const csp = header(headers, "Content-Security-Policy") ?? "";
    expect(directive(csp, "script-src")).toContain("'unsafe-eval'");
    expect(directive(csp, "connect-src")).toContain("ws:");
    expect(csp).not.toContain("upgrade-insecure-requests");
  });

  // Karar 0109: HSTS DEPLOY_ENV=production ile gelir.
  it("HSTS DEPLOY_ENV=production ile gelir, stagingde gelmez", () => {
    expect(
      securityHeaderOptionsFromEnv({ NODE_ENV: "production", DEPLOY_ENV: "production" }),
    ).toEqual({
      ...PROD,
      ga4: false,
      gtm: false,
      clarity: false,
      googleAds: false,
      metaPixel: false,
      umamiOrigin: null,
    });
    expect(
      securityHeaderOptionsFromEnv({ NODE_ENV: "production", DEPLOY_ENV: "staging" }).production,
    ).toBe(false);
    expect(securityHeaderOptionsFromEnv({ DEPLOY_ENV: "production" }).production).toBe(false);
    expect(securityHeaderOptionsFromEnv({ NODE_ENV: "production" }).production).toBe(false);
    expect(securityHeaderOptionsFromEnv({ NODE_ENV: "development" }).development).toBe(true);
  });

  it("yönetim yolları genel başlıkları ve noindex'i alır", () => {
    const routes = securityHeaderRoutes(PROD);
    const all = routes.find((r) => r.source === "/:path*");
    expect(header(all?.headers ?? [], "Content-Security-Policy")).toContain(
      "frame-ancestors 'none'",
    );
    for (const source of ["/yonetim", "/yonetim/:path*"]) {
      const admin = routes.find((r) => r.source === source);
      expect(header(admin?.headers ?? [], "X-Robots-Tag")).toBe("noindex, nofollow");
    }
  });

  it("token taşıyan yollar no-referrer alır ve genel girdiden SONRA gelir", () => {
    const routes = securityHeaderRoutes(PROD);
    const globalIndex = routes.findIndex((r) => r.source === "/:path*");
    for (const source of ["/giris/dogrula", "/abonelik-iptali", "/api/email/unsubscribe"]) {
      const index = routes.findIndex((r) => r.source === source);
      expect(index).toBeGreaterThan(globalIndex);
      expect(header(routes[index]?.headers ?? [], "Referrer-Policy")).toBe("no-referrer");
    }
  });

  // Karar 0087: GA4 yalnızca geçerli ölçüm kimliğiyle ve yönetim alanı hariç.
  it("GA4 kimliği yoksa ya da geçersizse CSP genişlemez", () => {
    for (const value of [undefined, "", "UA-12345-1", "G-<script>", "g-abc"]) {
      const options = securityHeaderOptionsFromEnv({
        NODE_ENV: "production",
        DEPLOY_ENV: "production",
        GA4_MEASUREMENT_ID: value,
      });
      expect(options.ga4).toBe(false);
      const csp = contentSecurityPolicy(options);
      expect(directive(csp, "script-src")).toEqual(["'self'", "'unsafe-inline'"]);
      expect(directive(csp, "connect-src")).toEqual(["'self'"]);
    }
  });

  it("GA4 etkinken yalnızca Google ölçüm kökenleri eklenir", () => {
    const options = securityHeaderOptionsFromEnv({
      NODE_ENV: "production",
      DEPLOY_ENV: "production",
      GA4_MEASUREMENT_ID: "G-ABC123DEF4",
    });
    expect(options.ga4).toBe(true);
    const csp = contentSecurityPolicy(options);
    expect(directive(csp, "script-src")).toEqual([
      "'self'",
      "'unsafe-inline'",
      "https://www.googletagmanager.com",
    ]);
    expect(directive(csp, "connect-src")).toEqual([
      "'self'",
      "https://*.google-analytics.com",
      "https://*.analytics.google.com",
      "https://analytics.google.com",
      "https://www.googletagmanager.com",
    ]);
    // Diğer yönergeler değişmez: font, çerçeve, form ve nesne kuralları aynı.
    expect(directive(csp, "font-src")).toEqual(["'self'"]);
    expect(directive(csp, "frame-src")).toEqual(["'self'"]);
    expect(directive(csp, "frame-ancestors")).toEqual(["'none'"]);
    expect(directive(csp, "default-src")).toEqual(["'self'"]);
  });

  it("GA4 etkinken yönetim alanı Google kökenleri OLMAYAN CSP ile ezilir", () => {
    const options = { ...PROD, ga4: true };
    const routes = securityHeaderRoutes(options);
    const globalIndex = routes.findIndex((r) => r.source === "/:path*");
    for (const source of ["/yonetim", "/yonetim/:path*"]) {
      const index = routes.findIndex((r) => r.source === source);
      expect(index).toBeGreaterThan(globalIndex);
      const csp = header(routes[index]?.headers ?? [], "Content-Security-Policy") ?? "";
      expect(csp).not.toContain("googletagmanager");
      expect(csp).not.toContain("google-analytics");
      expect(csp).not.toContain("analytics.google");
      expect(directive(csp, "script-src")).toEqual(["'self'", "'unsafe-inline'"]);
    }
    // GA4 kapalıyken yönetim girdisi CSP taşımaz (genel CSP zaten dar).
    const plain = securityHeaderRoutes(PROD).find((r) => r.source === "/yonetim");
    expect(header(plain?.headers ?? [], "Content-Security-Policy")).toBeUndefined();
  });

  it("ölçüm araçları açıkken üretim CSP'si eval vermez, Google'a joker kök eklemez", () => {
    const csp = contentSecurityPolicy({ ...PROD, ga4: true, gtm: true, googleAds: true });
    expect(csp).not.toContain("unsafe-eval");
    const connect = directive(csp, "connect-src");
    expect(connect).toContain("https://analytics.google.com");
    expect(connect).toContain("https://ad.doubleclick.net");
    expect(connect).not.toContain("https://*.google.com");
    expect(connect).not.toContain("https://*.doubleclick.net");
  });

  // Karar 0116: Umami yalnızca geçerli kök adres + web sitesi kimliğiyle ve yönetim alanı hariç.
  const UMAMI_SITE = "123e4567-e89b-42d3-a456-426614174000";
  const UMAMI_ENV = {
    NODE_ENV: "production",
    DEPLOY_ENV: "production",
    UMAMI_BASE_URL: "https://analytics.manicepte.com",
    UMAMI_WEBSITE_ID: UMAMI_SITE,
  };

  it("Umami yapılandırması eksik ya da geçersizse CSP genişlemez", () => {
    for (const env of [
      { ...UMAMI_ENV, UMAMI_WEBSITE_ID: undefined },
      { ...UMAMI_ENV, UMAMI_BASE_URL: undefined },
      { ...UMAMI_ENV, UMAMI_BASE_URL: "http://analytics.manicepte.com" },
      { ...UMAMI_ENV, UMAMI_BASE_URL: "https://analytics.manicepte.com/x" },
      { ...UMAMI_ENV, UMAMI_WEBSITE_ID: "<script>" },
    ]) {
      const options = securityHeaderOptionsFromEnv(env);
      expect(options.umamiOrigin).toBeNull();
      const csp = contentSecurityPolicy(options);
      expect(directive(csp, "script-src")).toEqual(["'self'", "'unsafe-inline'"]);
      expect(directive(csp, "connect-src")).toEqual(["'self'"]);
    }
  });

  it("Umami etkinken yalnızca o köken script-src ve connect-src'ye eklenir", () => {
    const options = securityHeaderOptionsFromEnv(UMAMI_ENV);
    expect(options.umamiOrigin).toBe("https://analytics.manicepte.com");
    const csp = contentSecurityPolicy(options);
    expect(directive(csp, "script-src")).toEqual([
      "'self'",
      "'unsafe-inline'",
      "https://analytics.manicepte.com",
    ]);
    expect(directive(csp, "connect-src")).toEqual(["'self'", "https://analytics.manicepte.com"]);
    expect(directive(csp, "default-src")).toEqual(["'self'"]);
    expect(directive(csp, "frame-src")).toEqual(["'self'"]);
  });

  it("Umami etkinken yönetim alanı Umami kökeni OLMAYAN CSP ile ezilir", () => {
    const options = securityHeaderOptionsFromEnv(UMAMI_ENV);
    const routes = securityHeaderRoutes(options);
    for (const source of ["/yonetim", "/yonetim/:path*"]) {
      const route = routes.find((r) => r.source === source);
      const csp = header(route?.headers ?? [], "Content-Security-Policy") ?? "";
      expect(csp).not.toContain("analytics.manicepte.com");
      expect(directive(csp, "script-src")).toEqual(["'self'", "'unsafe-inline'"]);
    }
  });
});

describe("katalog toplama CSP'si (karar 0117)", () => {
  const options = { development: false, production: true, ga4: true };
  it("yalnız toplama sayfasında Hepsiburada connect-src alır; genel CSP almaz", () => {
    const routes = securityHeaderRoutes(options);
    const csp = (source: string) =>
      routes
        .filter((r) => r.source === source)
        .flatMap((r) => r.headers)
        .find((h) => h.key === "Content-Security-Policy")?.value ?? "";
    expect(csp("/yonetim/katalog/toplama")).toContain(
      "connect-src 'self' https://www.hepsiburada.com",
    );
    expect(csp("/yonetim/katalog/toplama")).not.toContain("googletagmanager");
    // Karar 0230: Trendyol yolu ayni sayfayi gosterir; HB toplayicisi orada da calisir.
    expect(csp("/yonetim/katalog/toplama/trendyol")).toContain(
      "connect-src 'self' https://www.hepsiburada.com",
    );
    expect(csp("/:path*")).not.toContain("hepsiburada");
    expect(csp("/yonetim/:path*")).not.toContain("hepsiburada");
  });

  // Karar 0219: GTM/Clarity kökenleri yalnızca kimlik tanımlıyken; yönetimde yok.
  it("GTM ve Clarity kökenleri yalnızca açıkken CSP'ye girer, yönetimde girmez", () => {
    const off = contentSecurityPolicy(PROD);
    expect(off).not.toContain("googletagmanager.com");
    expect(off).not.toContain("clarity.ms");
    const on = contentSecurityPolicy({ ...PROD, gtm: true, clarity: true });
    expect(on).toContain("script-src 'self' 'unsafe-inline' https://www.googletagmanager.com");
    expect(on).toContain("https://www.clarity.ms");
    // Asıl clarity.js scripts.clarity.ms kökeninden yüklenir; yoksa kayıt CSP ile engellenir.
    expect(on).toMatch(/script-src [^;]*https:\/\/scripts\.clarity\.ms/);
    expect(on).toContain("frame-src 'self' https://www.googletagmanager.com");
    const routes = securityHeaderRoutes({ ...PROD, gtm: true, clarity: true });
    const admin = routes.find((r) => r.source === "/yonetim");
    expect(header(admin?.headers ?? [], "Content-Security-Policy")).not.toContain(
      "googletagmanager.com",
    );
  });
});

describe("ana sayfada sohbet/arama turu dizinlenmez (karar 0204)", () => {
  it("/?s= ve /?q= icin X-Robots-Tag noindex; parametresiz / bu basligi almaz", () => {
    const routes = securityHeaderRoutes(PROD);
    const keyed = routes.filter(
      (r) => r.source === "/" && "has" in r && (r as { has?: unknown[] }).has !== undefined,
    );
    const keys = keyed.map((r) => (r as { has: { key: string }[] }).has[0]?.key).sort();
    expect(keys).toEqual(["q", "s"]);
    for (const route of keyed) {
      expect(route.headers).toContainEqual({ key: "X-Robots-Tag", value: "noindex, nofollow" });
    }
    expect(routes.filter((r) => r.source === "/" && !("has" in r))).toHaveLength(0);
  });
});
