import { describe, expect, it } from "vitest";
import { buildTable } from "./report.ts";
import type { Claim } from "./types.ts";
import { attributeKey, normalizeValue } from "./units.ts";

const claim = (id: string, entity: string, attribute: string, value: string): Claim => ({
  id,
  sourceId: "s1",
  entity,
  attribute,
  value,
  quote: value,
  kind: "spec",
});

describe("tablo birimleri", () => {
  it("birimleri metrikleştirir, asıl yazımı korur", () => {
    expect(normalizeValue("5.22 lbs")).toBe("2,37 kg (5,22 lbs)");
    expect(normalizeValue("230 air watts")).toBe("230 AW");
    expect(normalizeValue("0.09 gal")).toBe("0,34 L (0.09 gal)");
    expect(normalizeValue("2.61kg")).toBe("2,61 kg");
    expect(normalizeValue("4,000 mAh")).toBe("4000 mAh");
    expect(normalizeValue("4.000 mAh")).toBe("4000 mAh");
    expect(attributeKey("pil omru")).toBe("pil ömrü");
    expect(normalizeValue("1,5 L")).toBe("1,5 L");
    expect(normalizeValue('6.2"')).toBe("6,2 inç");
    expect(normalizeValue("2.6 kg (5.7 lbs)")).toBe("2,6 kg");
  });

  it("aynı özelliğin yazımlarını ve yinelenen satırı birleştirir", () => {
    expect(attributeKey("Batarya kapasitesi")).toBe(attributeKey("pil kapasitesi"));
    const rows = buildTable(
      [
        claim("c1", "A", "batarya kapasitesi", "4,000 mAh"),
        claim("c2", "B", "pil kapasitesi", "4000 mAh"),
        claim("c3", "A", "ekran boyutu", "6.2 inç"),
        claim("c4", "B", "ekran boyutu", "6.2 inch"),
        claim("c5", "A", "ekran boyutu ve çözünürlüğü", "6.2 FHD+"),
        claim("c6", "B", "ekran boyutu ve çözünürlüğü", "6.2 FHD+"),
      ],
      ["A", "B"],
    );
    expect(rows.map((r) => r.attribute)).toEqual(["Pil kapasitesi", "Ekran boyutu"]);
    expect(rows[0]?.cells.map((c) => c.value)).toEqual(["4000 mAh", "4000 mAh"]);
  });
});
