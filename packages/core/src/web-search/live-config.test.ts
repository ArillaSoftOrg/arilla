import { describe, expect, it } from "vitest";
import { AI_OPERATIONS } from "../admin/coverage.ts";
import {
  isLiveShoppingEnabled,
  LIVE_LIMIT_CEILING,
  LIVE_LIMIT_DEFAULTS,
  LIVE_USAGE_OPERATION,
  liveLimits,
} from "./live-config.ts";

const KEY = "SENTETIKANAHTAR0123456789abcdef";

describe("isLiveShoppingEnabled", () => {
  const base = { LIVE_SHOPPING_ENABLED: "true", SERPAPI_API_KEY: KEY };

  it("varsayılan KAPALI", () => {
    expect(isLiveShoppingEnabled({})).toBe(false);
    expect(isLiveShoppingEnabled({ LIVE_SHOPPING_ENABLED: "" })).toBe(false);
    expect(isLiveShoppingEnabled({ LIVE_SHOPPING_ENABLED: "false", SERPAPI_API_KEY: KEY })).toBe(
      false,
    );
    expect(isLiveShoppingEnabled({ LIVE_SHOPPING_ENABLED: "1", SERPAPI_API_KEY: KEY })).toBe(false);
  });

  it("anahtar olmadan ya da biçimsiz anahtarla açılmaz", () => {
    expect(isLiveShoppingEnabled({ LIVE_SHOPPING_ENABLED: "true" })).toBe(false);
    expect(isLiveShoppingEnabled({ ...base, SERPAPI_API_KEY: "kisa" })).toBe(false);
    expect(
      isLiveShoppingEnabled({ ...base, SERPAPI_API_KEY: "bosluk iceren anahtar 123456" }),
    ).toBe(false);
  });

  it("geliştirmede ve önizlemede bayrak + anahtar yeterli", () => {
    expect(isLiveShoppingEnabled(base)).toBe(true);
    expect(isLiveShoppingEnabled({ ...base, NODE_ENV: "development" })).toBe(true);
    expect(isLiveShoppingEnabled({ ...base, DEPLOY_ENV: "preview" })).toBe(true);
  });

  it("ÜRETİMDE hukuki onay bayrağı olmadan ASLA açılmaz", () => {
    expect(isLiveShoppingEnabled({ ...base, NODE_ENV: "production" })).toBe(false);
    expect(isLiveShoppingEnabled({ ...base, DEPLOY_ENV: "production" })).toBe(false);
    expect(
      isLiveShoppingEnabled({
        ...base,
        DEPLOY_ENV: "production",
        LIVE_SHOPPING_LEGAL_APPROVED: "false",
      }),
    ).toBe(false);
    expect(
      isLiveShoppingEnabled({
        ...base,
        DEPLOY_ENV: "production",
        LIVE_SHOPPING_LEGAL_APPROVED: "yes",
      }),
    ).toBe(false);
    // Gemini web aramasının onayı SerpApi için GEÇERLİ DEĞİLDİR (ayrı hukuki konu).
    expect(
      isLiveShoppingEnabled({
        ...base,
        DEPLOY_ENV: "production",
        WEB_SEARCH_LEGAL_APPROVED: "true",
      }),
    ).toBe(false);
    expect(
      isLiveShoppingEnabled({
        ...base,
        DEPLOY_ENV: "production",
        LIVE_SHOPPING_LEGAL_APPROVED: "true",
      }),
    ).toBe(true);
  });
});

describe("liveLimits", () => {
  it("varsayılanlar: aylık 200, saatlik sistem 40; arama/detay ayrı kullanıcı sınırları", () => {
    const l = liveLimits({});
    expect(l).toEqual(LIVE_LIMIT_DEFAULTS);
    expect(l.monthly).toBe(200);
    expect(l.hourly).toBe(40);
    expect(l.userHour.search).not.toBe(l.userHour.resolve);
  });

  it("ortam değişkeni sınırı yalnız DÜŞÜRÜR; tavanın üstü tavana indirilir", () => {
    const low = liveLimits({
      LIVE_SHOPPING_MONTHLY_CAP: "50",
      LIVE_SHOPPING_HOURLY_CAP: "10",
      LIVE_SHOPPING_DAILY_CAP: "5",
      LIVE_SHOPPING_USER_SEARCH_HOUR: "1",
    });
    expect(low.monthly).toBe(50);
    expect(low.hourly).toBe(10);
    expect(low.daily).toBe(5);
    expect(low.userHour.search).toBe(1);

    const high = liveLimits({
      LIVE_SHOPPING_MONTHLY_CAP: "250", // ücretsiz planın tamamı: İZİN YOK
      LIVE_SHOPPING_HOURLY_CAP: "50",
      LIVE_SHOPPING_DAILY_CAP: "999999",
      LIVE_SHOPPING_USER_RESOLVE_DAY: "500",
    });
    expect(high.monthly).toBe(LIVE_LIMIT_CEILING.monthly);
    expect(high.monthly).toBe(200);
    expect(high.hourly).toBe(LIVE_LIMIT_CEILING.hourly);
    expect(high.hourly).toBe(40);
    expect(high.daily).toBe(LIVE_LIMIT_CEILING.daily);
    expect(high.userDay.resolve).toBe(LIVE_LIMIT_CEILING.userDay.resolve);
  });

  it("0 geçerlidir (işlem kapatılır); geçersiz değer varsayılana düşer", () => {
    expect(liveLimits({ LIVE_SHOPPING_MONTHLY_CAP: "0" }).monthly).toBe(0);
    for (const bad of ["", " ", "-5", "abc", "1.5", "1e3", "99999999"]) {
      expect(liveLimits({ LIVE_SHOPPING_MONTHLY_CAP: bad }).monthly, bad).toBe(200);
    }
  });
});

describe("api_usage işlemleri", () => {
  it("arama ve ürün detayı ayrı işlem adı taşır; mevcut Gemini işlemleriyle çakışmaz", () => {
    expect(LIVE_USAGE_OPERATION).toEqual({
      search: "live_shopping_search",
      resolve: "live_shopping_resolve",
    });
    expect(LIVE_USAGE_OPERATION.search).not.toBe(LIVE_USAGE_OPERATION.resolve);
    expect(Object.values(LIVE_USAGE_OPERATION)).not.toContain("web_search_grounded");
  });

  it("yönetim kaydında (admin/coverage.ts) iki işlem de sınıflı: provider_credit, core yazar", () => {
    for (const operation of Object.values(LIVE_USAGE_OPERATION)) {
      expect(AI_OPERATIONS[operation], operation).toMatchObject({
        writer: "core",
        pricing: "provider_credit",
      });
    }
  });
});
