import { describe, expect, it } from "vitest";
import { normalizeAppUrl, readAppUrl, requireAppUrl } from "./app-url.ts";

describe("normalizeAppUrl", () => {
  it("tanimsiz veya bos degerde undefined doner", () => {
    expect(normalizeAppUrl(undefined)).toBeUndefined();
    expect(normalizeAppUrl("")).toBeUndefined();
    expect(normalizeAppUrl("   ")).toBeUndefined();
  });

  it("bosluklari ve sondaki slash'i kaldirir", () => {
    expect(normalizeAppUrl("  https://alan-adi.com/  ")).toBe("https://alan-adi.com");
    expect(normalizeAppUrl("https://alan-adi.com")).toBe("https://alan-adi.com");
  });

  it("tirnak icindeki degeri kabul eder", () => {
    expect(normalizeAppUrl('"https://alan-adi.com/"')).toBe("https://alan-adi.com");
  });

  it("portu korur", () => {
    expect(normalizeAppUrl("http://localhost:3000")).toBe("http://localhost:3000");
  });

  it("protokolsuz degeri reddeder", () => {
    expect(() => normalizeAppUrl("alan-adi.com")).toThrow(/APP_URL/);
  });

  it("http/https disindaki protokolu reddeder", () => {
    expect(() => normalizeAppUrl("ftp://alan-adi.com")).toThrow(/http/);
  });

  it("yol, sorgu veya hash iceren degeri reddeder", () => {
    expect(() => normalizeAppUrl("https://alan-adi.com/tr")).toThrow(/kok adres/);
    expect(() => normalizeAppUrl("https://alan-adi.com/?x=1")).toThrow(/kok adres/);
    expect(() => normalizeAppUrl("https://alan-adi.com/#a")).toThrow(/kok adres/);
  });
});

describe("readAppUrl", () => {
  it("hicbir sey tanimli degilse (yerel) undefined doner", () => {
    expect(readAppUrl({})).toBeUndefined();
    expect(readAppUrl({ APP_URL: "  " })).toBeUndefined();
  });

  it("APP_URL'i normalize eder", () => {
    expect(readAppUrl({ APP_URL: "https://alan-adi.com/" })).toBe("https://alan-adi.com");
  });

  it("yerel production build'de (DEPLOY_ENV yok) http://localhost'a izin verir", () => {
    expect(readAppUrl({ APP_URL: "http://localhost:3000" })).toBe("http://localhost:3000");
  });

  it("DEPLOY_ENV=production:  hicbir sey cozulmezse firlatir", () => {
    expect(() => readAppUrl({ DEPLOY_ENV: "production" })).toThrow(/Uretimde/);
    expect(() => readAppUrl({ DEPLOY_ENV: "production", APP_URL: " " })).toThrow(/tanimli degil/);
  });

  it("DEPLOY_ENV=production:  http reddedilir", () => {
    expect(() => readAppUrl({ DEPLOY_ENV: "production", APP_URL: "http://alan-adi.com" })).toThrow(
      /https/,
    );
  });

  it("DEPLOY_ENV=production:  localhost reddedilir", () => {
    for (const url of ["https://localhost", "https://127.0.0.1:3000", "https://app.localhost"]) {
      expect(() => readAppUrl({ DEPLOY_ENV: "production", APP_URL: url })).toThrow(/localhost/);
    }
  });

  it("DEPLOY_ENV=production: APP_URL yoksa, http ya da localhost ise firlatir", () => {
    expect(() => readAppUrl({ DEPLOY_ENV: "production" })).toThrow(/Uretimde/);
    expect(() => readAppUrl({ DEPLOY_ENV: "production", APP_URL: "http://alan-adi.com" })).toThrow(
      /https/,
    );
    expect(() =>
      readAppUrl({ DEPLOY_ENV: "production", APP_URL: "https://localhost:3000" }),
    ).toThrow(/localhost/);
  });

  it("DEPLOY_ENV=production: gecerli https adresini doner", () => {
    expect(readAppUrl({ DEPLOY_ENV: "production", APP_URL: "https://alan-adi.com/" })).toBe(
      "https://alan-adi.com",
    );
  });

  it("DEPLOY_ENV=staging uretim kapisini acmaz (yerel QA adresi calisir)", () => {
    expect(readAppUrl({ DEPLOY_ENV: "staging", APP_URL: "http://localhost:3000" })).toBe(
      "http://localhost:3000",
    );
  });
});

describe("requireAppUrl", () => {
  it("tanimsizsa firlatir", () => {
    expect(() => requireAppUrl({})).toThrow(/tanimli degil/);
  });

  it("tanimliysa normalize edilmis degeri doner", () => {
    expect(requireAppUrl({ APP_URL: "https://alan-adi.com/" })).toBe("https://alan-adi.com");
  });
});

describe("normalizeAppUrl kimlik bilgisi", () => {
  it("parola iceren degeri reddeder ve mesajda degeri gostermez", () => {
    let message = "";
    try {
      normalizeAppUrl("https://:gizli-parola@alan-adi.com");
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/kullanici adi\/parola/);
    expect(message).not.toContain("gizli-parola");
  });
});
