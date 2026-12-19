import { describe, expect, it } from "vitest";
import {
  isTrendEffectivelyFeatured,
  isTrendIndexable,
  isTrendInSitemap,
  isTrendListed,
  isTrendSchedulePolicyEnabled,
  istanbulDayOf,
  istanbulDayStart,
  istanbulDaysFromWindow,
  istanbulWindowFromDays,
  trendNeedsSeasonNote,
  trendPhase,
} from "./schedule.ts";
import { isTrendActiveNow } from "./sections.ts";

const from = new Date("2026-09-01T00:00:00Z");
const until = new Date("2026-11-30T00:00:00Z");
const seasonal = { trendType: "seasonal", activeFrom: from, activeUntil: until };

describe("trendPhase", () => {
  it("baslangic dahil, bitis haric", () => {
    expect(trendPhase(seasonal, new Date(from.getTime() - 1))).toBe("upcoming");
    expect(trendPhase(seasonal, from)).toBe("live");
    expect(trendPhase(seasonal, new Date(until.getTime() - 1))).toBe("live");
    expect(trendPhase(seasonal, until)).toBe("ended");
  });

  it("evergreen pencereyi yok sayar", () => {
    expect(trendPhase({ ...seasonal, trendType: "evergreen" }, new Date("2030-01-01Z"))).toBe(
      "permanent",
    );
  });

  it("iki ucu da bos sezonluk/kampanya takvimsizdir; tek uclu pencere sinirsiz uc sayar", () => {
    const now = new Date("2026-10-01Z");
    expect(trendPhase({ trendType: "seasonal", activeFrom: null, activeUntil: null }, now)).toBe(
      "unscheduled",
    );
    expect(trendPhase({ trendType: "campaign", activeFrom: null, activeUntil: null }, now)).toBe(
      "unscheduled",
    );
    expect(trendPhase({ trendType: "seasonal", activeFrom: from, activeUntil: null }, now)).toBe(
      "live",
    );
    expect(trendPhase({ trendType: "seasonal", activeFrom: null, activeUntil: until }, now)).toBe(
      "live",
    );
    expect(trendPhase({ trendType: "seasonal", activeFrom: null, activeUntil: from }, now)).toBe(
      "ended",
    );
  });

  it("mevcut isTrendActiveNow ile geriye uyumlu: live <=> activeNow (sezonluk/kampanya, en az bir uc)", () => {
    const instants = [
      "2026-08-31T23:59:59Z",
      "2026-09-01T00:00:00Z",
      "2026-10-08T12:00:00Z",
      "2026-11-29T23:59:59Z",
      "2026-11-30T00:00:00Z",
      "2027-01-01T00:00:00Z",
    ].map((value) => new Date(value));
    for (const trendType of ["seasonal", "campaign"]) {
      for (const [activeFrom, activeUntil] of [
        [from, until],
        [from, null],
        [null, until],
      ] as const) {
        for (const now of instants) {
          const trend = { trendType, activeFrom, activeUntil };
          expect(trendPhase(trend, now) === "live").toBe(isTrendActiveNow(trend, now));
        }
      }
    }
  });

  it("UTC gece yarisi tohum tarihleri sessizce kaymaz: 31 Ekim 00:00Z bitis ayni ani gosterir", () => {
    const seed = {
      trendType: "seasonal",
      activeFrom: new Date("2026-08-15T00:00:00Z"),
      activeUntil: new Date("2026-10-31T00:00:00Z"),
    };
    // 31 Ekim 02:59 TSI = 30 Ekim 23:59 UTC: hala sezonda; 03:00 TSI = 00:00Z: bitti.
    expect(trendPhase(seed, new Date("2026-10-30T23:59:59Z"))).toBe("live");
    expect(trendPhase(seed, new Date("2026-10-31T00:00:00Z"))).toBe("ended");
    expect(trendPhase(seed, new Date("2026-08-14T23:59:59Z"))).toBe("upcoming");
    expect(trendPhase(seed, new Date("2026-08-15T00:00:00Z"))).toBe("live");
  });
});

describe("liste, one cikan, indeks ve sitemap politikasi", () => {
  it("listelenen fazlar: kalici, sezonda, takvimsiz", () => {
    expect(isTrendListed("permanent")).toBe(true);
    expect(isTrendListed("live")).toBe(true);
    expect(isTrendListed("unscheduled")).toBe(true);
    expect(isTrendListed("upcoming")).toBe(false);
    expect(isTrendListed("ended")).toBe(false);
  });

  it("featured sezon disinda etkisizdir ama bayrak degismez", () => {
    expect(isTrendEffectivelyFeatured(true, "live")).toBe(true);
    expect(isTrendEffectivelyFeatured(true, "ended")).toBe(false);
    expect(isTrendEffectivelyFeatured(true, "upcoming")).toBe(false);
    expect(isTrendEffectivelyFeatured(false, "live")).toBe(false);
  });

  it("indeks/sitemap: yaklasan noindex, biten kampanya noindex, biten sezonluk indekslenir", () => {
    expect(isTrendIndexable("upcoming", "seasonal")).toBe(false);
    expect(isTrendIndexable("upcoming", "campaign")).toBe(false);
    expect(isTrendIndexable("ended", "campaign")).toBe(false);
    expect(isTrendIndexable("ended", "seasonal")).toBe(true);
    expect(isTrendIndexable("live", "campaign")).toBe(true);
    expect(isTrendIndexable("permanent", "evergreen")).toBe(true);
    expect(isTrendIndexable("unscheduled", "seasonal")).toBe(true);
    for (const phase of ["permanent", "live", "upcoming", "ended", "unscheduled"] as const) {
      for (const type of ["evergreen", "seasonal", "campaign"]) {
        expect(isTrendInSitemap(phase, type)).toBe(isTrendIndexable(phase, type));
      }
    }
  });

  it("sezon notu yalniz biten sezonlukta", () => {
    expect(trendNeedsSeasonNote("ended", "seasonal")).toBe(true);
    expect(trendNeedsSeasonNote("ended", "campaign")).toBe(false);
    expect(trendNeedsSeasonNote("live", "seasonal")).toBe(false);
  });
});

describe("bayrak", () => {
  it("varsayilan kapali; yalniz 'on' acar", () => {
    expect(isTrendSchedulePolicyEnabled({})).toBe(false);
    expect(isTrendSchedulePolicyEnabled({ TRENDS_SCHEDULE_POLICY: "off" })).toBe(false);
    expect(isTrendSchedulePolicyEnabled({ TRENDS_SCHEDULE_POLICY: "1" })).toBe(false);
    expect(isTrendSchedulePolicyEnabled({ TRENDS_SCHEDULE_POLICY: " on " })).toBe(true);
  });
});

describe("Europe/Istanbul gun sinirlari", () => {
  it("gun baslangici 00:00 TSI = 21:00Z onceki gun", () => {
    expect(istanbulDayStart("2026-10-31").toISOString()).toBe("2026-10-30T21:00:00.000Z");
  });

  it("gun bazli pencere: son gun dahil, bitis sonraki gun 00:00 TSI (haric)", () => {
    const { activeFrom, activeUntil } = istanbulWindowFromDays("2026-08-15", "2026-10-31");
    expect(activeFrom?.toISOString()).toBe("2026-08-14T21:00:00.000Z");
    expect(activeUntil?.toISOString()).toBe("2026-10-31T21:00:00.000Z");
    const trend = { trendType: "seasonal", activeFrom, activeUntil };
    expect(trendPhase(trend, new Date("2026-10-31T20:59:59Z"))).toBe("live"); // 31 Ekim 23:59 TSI
    expect(trendPhase(trend, new Date("2026-10-31T21:00:00Z"))).toBe("ended"); // 1 Kasim 00:00 TSI
  });

  it("yil sonu ve artik yil", () => {
    const w = istanbulWindowFromDays("2026-12-31", "2027-12-31");
    expect(w.activeUntil?.toISOString()).toBe("2027-12-31T21:00:00.000Z");
    expect(istanbulWindowFromDays(null, "2028-02-29").activeUntil?.toISOString()).toBe(
      "2028-02-29T21:00:00.000Z",
    );
  });

  it("gun gosterimi gidis-donus; UTC tohum tarihi Istanbul'da ayni gunun 03:00'u", () => {
    const window = istanbulWindowFromDays("2026-08-15", "2026-10-31");
    expect(istanbulDaysFromWindow(window)).toEqual({
      firstDay: "2026-08-15",
      lastDay: "2026-10-31",
    });
    expect(istanbulDayOf(new Date("2026-10-31T00:00:00Z"))).toBe("2026-10-31");
    expect(istanbulDayOf(new Date("2026-10-31T21:00:00Z"))).toBe("2026-11-01");
    expect(istanbulDaysFromWindow({ activeFrom: null, activeUntil: null })).toEqual({
      firstDay: null,
      lastDay: null,
    });
  });

  it("gecersiz gun ve ters aralik reddedilir", () => {
    expect(() => istanbulDayStart("2026-02-30")).toThrow();
    expect(() => istanbulDayStart("31.10.2026")).toThrow();
    expect(() => istanbulWindowFromDays("2026-11-02", "2026-11-01")).toThrow();
    expect(istanbulWindowFromDays("2026-11-01", "2026-11-01").activeUntil).not.toBeNull();
  });
});
