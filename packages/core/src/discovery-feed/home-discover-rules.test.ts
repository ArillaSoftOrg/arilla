import { describe, expect, it } from "vitest";
import {
  GROUP_FAMILY,
  HOME_DISCOVER_EXCLUDE,
  HOME_DISCOVER_INCLUDE,
  HOME_DISCOVER_MIN_PRICE_KURUS,
  type HomeDiscoverGroup,
  interleaveCandidates,
  normalizeTitleKey,
} from "./home-discover-rules.ts";

const cand = (productId: number, group: HomeDiscoverGroup, groupRank: number, key?: string) => ({
  productId,
  group,
  groupRank,
  dedupeKey: key ?? `p:${productId}`,
});

describe("home discover rules", () => {
  it("asgari fiyat 250 TL (kuruş)", () => {
    expect(HOME_DISCOVER_MIN_PRICE_KURUS).toBe(25_000);
  });

  it("kapsam dışı kökler izin listesinde yok; dışlananlar izinli bir önekin altında", () => {
    const roots = HOME_DISCOVER_INCLUDE.map((r) => r.path.split("/")[0]);
    for (const banned of ["ev-yasam", "supermarket", "anne-bebek", "petshop", "oto-bahce"]) {
      expect(roots).not.toContain(banned);
    }
    for (const exc of HOME_DISCOVER_EXCLUDE) {
      expect(
        HOME_DISCOVER_INCLUDE.some((r) => exc === r.path || exc.startsWith(`${r.path}/`)) ||
          exc.startsWith("elektronik/"),
      ).toBe(true);
    }
    // Sekiz istenen alan da temsil edilir.
    expect(new Set(HOME_DISCOVER_INCLUDE.map((r) => r.group)).size).toBe(8);
    expect(Object.keys(GROUP_FAMILY)).toHaveLength(8);
  });

  it("harman: tek grup baskın olamaz, aileler paylarına yakın dağılır", () => {
    const list = [
      ...Array.from({ length: 60 }, (_, i) => cand(1000 + i, "elektronik", i + 1)),
      ...Array.from({ length: 30 }, (_, i) => cand(2000 + i, "kadin", i + 1)),
      ...Array.from({ length: 30 }, (_, i) => cand(3000 + i, "ayakkabi", i + 1)),
      ...Array.from({ length: 20 }, (_, i) => cand(4000 + i, "parfum", i + 1)),
    ];
    const out = interleaveCandidates(list, 40);
    const count = (g: HomeDiscoverGroup) => out.filter((c) => c.group === g).length;
    expect(out).toHaveLength(40);
    expect(count("elektronik")).toBeLessThanOrEqual(20);
    expect(count("parfum")).toBeGreaterThanOrEqual(4);
    expect(count("kadin")).toBeGreaterThanOrEqual(5);
    expect(count("ayakkabi")).toBeGreaterThanOrEqual(5);
  });

  it("aynı model/başlık anahtarı bir kez alınır", () => {
    const out = interleaveCandidates(
      [cand(1, "kadin", 1, "m:a"), cand(2, "kadin", 2, "m:a"), cand(3, "erkek", 1, "m:b")],
      10,
    );
    expect(out.map((c) => c.productId).sort()).toEqual([1, 3]);
  });

  it("deterministik ve limit aşılmaz", () => {
    const list = Array.from({ length: 30 }, (_, i) => cand(i + 1, i % 2 ? "parfum" : "canta", i));
    expect(interleaveCandidates(list, 7)).toEqual(interleaveCandidates([...list].reverse(), 7));
    expect(interleaveCandidates(list, 7)).toHaveLength(7);
  });

  it("yalnız bir ailede aday varsa onu doldurur (kural gevşemez, aday uydurulmaz)", () => {
    const out = interleaveCandidates([cand(1, "parfum", 1), cand(2, "parfum", 2)], 60);
    expect(out).toHaveLength(2);
  });

  it("başlık anahtarı noktalama ve büyük/küçük harf farkını yok sayar", () => {
    expect(normalizeTitleKey("Nike  Air-Max, 90!")).toBe(normalizeTitleKey("nike air max 90"));
  });
});
