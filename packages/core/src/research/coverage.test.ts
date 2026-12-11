import { describe, expect, it } from "vitest";
import type { LlmJsonRequest } from "../llm/client.ts";
import { brandsWithout, coverageQueries, uncoveredNotes } from "./coverage.ts";
import { buildTable, reconcile } from "./report.ts";
import type { Claim, ResearchConstraints, Source } from "./types.ts";
import { attributeKey, measure, measuredAttribute, normalizeValue } from "./units.ts";

const constraints: ResearchConstraints = {
  category: "telefon",
  brands: ["Samsung", "Xiaomi"],
  budgetMin: null,
  budgetMax: null,
  requirements: [],
};

let id = 0;
const claim = (entity: string, attribute: string, value: string, criterion?: number): Claim => ({
  id: `c${++id}`,
  sourceId: "s1",
  entity,
  attribute,
  value,
  quote: value,
  kind: "spec",
  ...(criterion === undefined ? {} : { criterion }),
});
const sources: Source[] = [
  {
    id: "s1",
    url: "https://a.com",
    title: "a",
    snippet: "",
    date: null,
    domain: "a.com",
    tier: "review",
  },
];
const table = (claims: Claim[], entities: string[]) => {
  const { best, alternatives } = reconcile(claims, sources);
  return buildTable(best, entities, alternatives);
};

describe("research coverage", () => {
  it("finds requested brands without a product and says what has no evidence", () => {
    expect(brandsWithout(constraints.brands, ["Samsung Galaxy S25"])).toEqual(["Xiaomi"]);
    expect(
      uncoveredNotes({
        constraints,
        entities: ["Samsung Galaxy S25", "Xiaomi 15"],
        criteria: ["kamera", "ısınma"],
        claims: [claim("Samsung Galaxy S25", "kamera", "50 MP", 0)],
      }),
    ).toEqual([
      "Xiaomi için doğrulanabilir ürün bilgisi bulunamadı.",
      "Xiaomi 15 için doğrulanabilir bilgi bulunamadı.",
      '"ısınma" için kaynaklarda kanıt bulunamadı.',
    ]);
  });

  it("takes the targeted queries from the model and drops personal data", async () => {
    let seen = "";
    const queries = await coverageQueries(
      {
        question: "kamera için hangisi",
        constraints,
        entities: ["Xiaomi 15"],
        criteria: ["kamera"],
        claims: [],
      },
      async (request: LlmJsonRequest) => {
        seen = request.input;
        return {
          gaps: [
            { about: "Xiaomi 15 kamera", query: "Xiaomi 15 kamera inceleme" },
            { about: "x", query: "ara 0532 123 45 67" },
          ],
        };
      },
    );
    expect(seen).toContain("Xiaomi 15: bilgi yok");
    expect(queries).toEqual(["Xiaomi 15 kamera inceleme"]);
  });
});

describe("measured attributes", () => {
  it("does not mix charge time with run time, or consumption with power", () => {
    expect(measuredAttribute("batarya ömrü", "3 saat", "Şarj süresi 3 saat")).toBe("şarj süresi");
    expect(measuredAttribute("pil ömrü", "2 saat", "45 dk kullanım, 2 saat şarj")).toBe(
      "şarj süresi",
    );
    expect(measuredAttribute("pil ömrü", "45 dk", "45 dk kullanım, 2 saat şarj")).toBe("pil ömrü");
    expect(measuredAttribute("pil ömrü", "20 saat", "tek şarjla 20 saat video")).toBe("pil ömrü");
    expect(measuredAttribute("güç", "1,2 kWh", "yıkama başına 1,2 kWh tüketim")).toBe(
      "enerji tüketimi",
    );
    expect(measuredAttribute("motor gücü", "800 W", "800 W motor gücü")).toBe("motor gücü");
  });

  it("normalises units and compares only the same quantity", () => {
    expect(normalizeValue("45 dk")).toBe("45 dakika");
    expect(normalizeValue("8.9 lbs (ABD sürümü)")).toBe("4,04 kg (8,9 lbs) (ABD sürümü)");
    expect(normalizeValue("1 Lt")).toBe("1 L");
    expect(measure("0,5 L")).toEqual({ kind: "hacim", amount: 500 });
    expect(measure("%100")).toEqual({ kind: "%", amount: 100 });
    expect(measure("sessiz")).toBeNull();
    expect(attributeKey("Emiş gücü performansı")).toBe("emiş gücü");
    expect(attributeKey("batarya çalışma süresi")).toBe("pil ömrü");
  });

  it("keeps different quantities out of one row and out of the conflicts", () => {
    const rows = table(
      [
        claim("A 1", "emiş gücü", "315 AW"),
        claim("B 2", "emiş gücü", "150 AW"),
        claim("B 2", "emiş gücü performansı", "100%"),
        claim("A 1", "ağırlık", "1,8 kg"),
        claim("A 1", "ağırlık", "1800 g"),
        claim("B 2", "ağırlık", "2 kg"),
      ],
      ["A 1", "B 2"],
    );
    expect(rows.map((r) => r.attribute)).toEqual(["Emiş gücü", "Ağırlık"]);
    expect(rows.flatMap((r) => r.cells.flatMap((c) => c.alternatives ?? []))).toEqual([]);
    expect(rows[0]?.cells.map((c) => c.value)).toEqual(["315 AW", "150 AW"]);
  });
});
