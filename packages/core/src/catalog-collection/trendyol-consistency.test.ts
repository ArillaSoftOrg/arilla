import { describe, expect, it } from "vitest";
import type { TrendyolRichAttribute } from "./extract-trendyol-rich.ts";
import { consistencyFlags } from "./trendyol-consistency.ts";

const a = (keyName: string, valueName: string): TrendyolRichAttribute => ({
  keyName,
  valueName,
  keyId: 1,
  valueId: 1,
  typeId: 0,
  type: null,
  starred: false,
  searchable: false,
});

describe("trendyol title/spec consistency flags (decision 0285)", () => {
  it("flags the real 0232 sample: title says 1TB SSD, spec says no SSD", () => {
    const flags = consistencyFlags('Laptop 64GB RAM 1TB SSD 15.6"', [
      a("SSD Kapasitesi", "SSD Yok"),
      a("Ram (Sistem Belleği)", "1 GB"),
    ]);
    expect(flags.map((f) => f.kind).sort()).toEqual(["ram_capacity", "ssd_capacity"]);
    expect(flags[0]?.titleValue).toBeTruthy();
    expect(flags[0]?.specValue).toBeTruthy();
  });

  it("does not flag consistent laptop data", () => {
    const flags = consistencyFlags('MateBook D16 i5 16GB 1TB SSD 16" Gri', [
      a("SSD Kapasitesi", "1 TB"),
      a("Ram (Sistem Belleği)", "16 GB"),
      a("Ekran Boyutu", "16 inç"),
      a("Renk", "Gri"),
    ]);
    expect(flags).toEqual([]);
  });

  it("does not guess RAM when the title does not name it", () => {
    expect(consistencyFlags("iPhone 16 Pro 128GB", [a("RAM Kapasitesi", "8 GB")])).toEqual([]);
  });

  it("flags a screen size mismatch and a base color mismatch", () => {
    const flags = consistencyFlags('Monitör 27" Siyah', [
      a("Ekran Boyutu", "24 inç"),
      a("Renk", "Beyaz"),
    ]);
    expect(flags.map((f) => f.kind).sort()).toEqual(["base_color", "screen_inch"]);
  });

  it("stays silent when a color is not a base color (cannot decide)", () => {
    expect(consistencyFlags("iPhone Çöl Titanyum", [a("Renk", "Bej")])).toEqual([]);
  });
});
