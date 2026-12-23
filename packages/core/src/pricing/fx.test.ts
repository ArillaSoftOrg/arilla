import { describe, expect, it } from "vitest";
import {
  approximateTry,
  chooseQuote,
  type FxQuote,
  fxLiveEnabled,
  MAX_RATE_AGE_DAYS,
} from "./fx.ts";

const QUOTE: FxQuote = {
  source: "tcmb",
  base: "USD",
  rate: "49.39290000",
  rateKind: "forex_selling",
  effectiveDate: "2026-10-14",
  bulletin: "2026/194",
};
const NOW = new Date("2026-10-14T12:00:00Z");

describe("approximateTry (karar 0113)", () => {
  it("USD cent -> yaklasik TRY kurus, tamsayi ve yarim yukari", () => {
    // 22.11 USD * 49.3929 = 1092.077... TL
    expect(approximateTry(2211, "USD", QUOTE, NOW)).toEqual({
      approxTryMinor: 109208,
      originalMinor: 2211,
      currency: "USD",
      quote: QUOTE,
    });
    expect(approximateTry(1, "USD", { ...QUOTE, rate: "0.5" }, NOW)?.approxTryMinor).toBe(1);
  });

  it("kur yoksa, para birimi uyusmuyorsa ya da TRY ise donusum yok", () => {
    expect(approximateTry(2211, "USD", null, NOW)).toBeNull();
    expect(approximateTry(2211, "EUR", QUOTE, NOW)).toBeNull();
    expect(approximateTry(2211, "TRY", { ...QUOTE, base: "TRY" }, NOW)).toBeNull();
  });

  it("eski kur kullanilmaz (uydurma yok); hafta sonu boslugu tolere edilir", () => {
    const old = new Date(Date.parse("2026-10-14T00:00:00Z") + (MAX_RATE_AGE_DAYS + 1) * 86_400_000);
    expect(approximateTry(2211, "USD", QUOTE, old)).toBeNull();
    const weekend = new Date("2026-10-17T09:00:00Z");
    expect(approximateTry(2211, "USD", QUOTE, weekend)).not.toBeNull();
    expect(approximateTry(2211, "USD", { ...QUOTE, effectiveDate: "2026-10-20" }, NOW)).toBeNull();
  });

  it("gecersiz kur ve tutar reddedilir", () => {
    for (const rate of ["0", "-1", "abc", "1e3", ""]) {
      expect(approximateTry(2211, "USD", { ...QUOTE, rate }, NOW)).toBeNull();
    }
    expect(approximateTry(0, "USD", QUOTE, NOW)).toBeNull();
    expect(approximateTry(1.5, "USD", QUOTE, NOW)).toBeNull();
  });
});

const LIVE: FxQuote = {
  source: "exchangerate_dev",
  base: "USD",
  rate: "49.50000000",
  rateKind: "market_mid",
  effectiveDate: "2026-10-14",
  effectiveAt: "2026-10-14T13:45:00Z",
  bulletin: null,
};

describe("chooseQuote (karar 0255)", () => {
  const now = new Date("2026-10-14T14:00:00Z");

  it("canli kur TCMB bultenden yeni ve sapma <= %3 ise canli secilir", () => {
    expect(chooseQuote(QUOTE, LIVE, now)).toBe(LIVE);
  });

  it("canli kur yoksa ya da kapaliysa TCMB kalir", () => {
    expect(chooseQuote(QUOTE, null, now)).toBe(QUOTE);
  });

  it("canli kur bultenden ESKIYSE TCMB kullanilir (eski veri yeni resmi kuru ezmez)", () => {
    const old = { ...LIVE, effectiveAt: "2026-10-14T10:00:00Z" };
    expect(chooseQuote(QUOTE, old, now)).toBe(QUOTE);
  });

  it("%3'ten fazla sapan canli kur reddedilir", () => {
    expect(chooseQuote(QUOTE, { ...LIVE, rate: "52.00000000" }, now)).toBe(QUOTE);
    expect(chooseQuote(QUOTE, { ...LIVE, rate: "47.00000000" }, now)).toBe(QUOTE);
    expect(chooseQuote(QUOTE, { ...LIVE, rate: "50.00000000" }, now)?.source).toBe(
      "exchangerate_dev",
    );
  });

  it("gelecek, cok eski, gecersiz canli kur reddedilir", () => {
    expect(chooseQuote(QUOTE, { ...LIVE, effectiveAt: "2026-10-14T14:30:00Z" }, now)).toBe(QUOTE);
    expect(chooseQuote(QUOTE, { ...LIVE, effectiveAt: "2026-10-09T13:45:00Z" }, now)).toBe(QUOTE);
    expect(chooseQuote(QUOTE, { ...LIVE, effectiveAt: "bozuk" }, now)).toBe(QUOTE);
    expect(chooseQuote(QUOTE, { ...LIVE, rate: "0" }, now)).toBe(QUOTE);
    expect(chooseQuote(QUOTE, { ...LIVE, rate: "abc" }, now)).toBe(QUOTE);
  });

  it("TCMB eskiyse canli kur tek basina gecerli olabilir; ikisi de yoksa null", () => {
    const oldTcmb = { ...QUOTE, effectiveDate: "2026-10-01" };
    expect(chooseQuote(oldTcmb, LIVE, now)).toBe(LIVE);
    expect(chooseQuote(oldTcmb, null, now)).toBeNull();
    expect(chooseQuote(null, null, now)).toBeNull();
  });

  it("hafta sonu: Cuma kapanisi (bulten sonrasi) pazar gunu gecerlidir", () => {
    const friday = { ...LIVE, effectiveDate: "2026-10-16", effectiveAt: "2026-10-16T21:59:59Z" };
    const bulletin = { ...QUOTE, effectiveDate: "2026-10-16" };
    expect(chooseQuote(bulletin, friday, new Date("2026-10-18T19:00:00Z"))).toBe(friday);
  });

  it("canli kurla donusum: zaman penceresi disindaysa null", () => {
    expect(approximateTry(1000, "USD", LIVE, now)?.approxTryMinor).toBe(49500);
    expect(approximateTry(1000, "USD", LIVE, new Date("2026-10-19T00:00:00Z"))).toBeNull();
  });
});

describe("fxLiveEnabled", () => {
  it("yalniz FX_LIVE_MODE=on acar (off/shadow/bos/bozuk kapali)", () => {
    expect(fxLiveEnabled({ FX_LIVE_MODE: "on" })).toBe(true);
    expect(fxLiveEnabled({ FX_LIVE_MODE: " ON " })).toBe(true);
    for (const value of ["off", "shadow", "", "true", "1", undefined]) {
      expect(fxLiveEnabled({ FX_LIVE_MODE: value })).toBe(false);
    }
  });
});
