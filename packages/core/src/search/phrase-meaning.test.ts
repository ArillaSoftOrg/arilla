import { describe, expect, it } from "vitest";

import type { LexiconEntry } from "./lexicon.ts";
import { BUILTIN_RULE_SNAPSHOT as S } from "./rules/builtin.ts";
import { titleOutcome } from "./rules/classify.ts";
import { planQuery } from "./rules/plan.ts";
import { buildTextSlots } from "./text-match.ts";

const syn = (normalized: string, ...surfaces: string[]): LexiconEntry[] =>
  surfaces.map((surface) => ({ kind: "synonym", surface, normalized, weight: 1 }) as LexiconEntry);

const LEXICON = [
  ...syn("laptop", "laptop", "dizüstü", "dizüstü bilgisayar"),
  ...syn("sogutucu", "soğutucu", "cooler", "cooling", "cooling pad", "laptop soğutucu"),
  ...syn("telefon", "telefon", "phone", "cep telefonu"),
  ...syn("telefon-tutucu", "tutucu", "holder", "telefon tutucu", "phone holder"),
  ...syn("canta", "çanta", "çantası", "bag"),
  ...syn("pil", "batarya", "pil"),
  ...syn("musluk", "musluk", "batarya musluk"),
  ...syn("oyun", "oyun"),
  ...syn("kumanda", "kumanda", "kolu", "oyun kolu"),
  ...syn("parfum", "parfum", "eau de parfum"),
];

const slots = (q: string) => buildTextSlots(q, LEXICON);
const slotWith = (q: string, word: string) => slots(q).find((slot) => slot.includes(word));

describe("multi-word meaning (decision 0297)", () => {
  it.each([
    ["laptop soğutucu", "laptop", "sogutucu"],
    ["telefon tutucu", "telefon", "tutucu"],
    ["phone holder", "phone", "holder"],
  ])("keeps both requirements of '%s'", (query, first, second) => {
    expect(slots(query)).toHaveLength(2);
    expect(slotWith(query, first)).toBeDefined();
    expect(slotWith(query, second)).toBeDefined();
    expect(slotWith(query, first)).not.toBe(slotWith(query, second));
  });

  it.each(["cep telefonu", "eau de parfum", "batarya musluk", "oyun kolu", "dizüstü bilgisayar"])(
    "keeps the true synonym phrase '%s' as one slot",
    (query) => {
      expect(slots(query)).toHaveLength(1);
    },
  );

  it("reads notebook as laptop only as a modifier", () => {
    expect(slotWith("notebook soğutucu", "notebook")).toContain("laptop");
    expect(slotWith("laptop çantası", "laptop")).toContain("notebook");
    expect(slots("notebook")).toEqual([["notebook"]]);
    expect(slotWith("laptop", "laptop")).not.toContain("notebook");
  });
});

describe("internal fan versus external cooler", () => {
  const out = (q: string, title: string) => titleOutcome(title, planQuery(q, S), S);
  const internal = [
    "New laptop cpu cooling fan for HP ProBook 445 440 G4",
    "12032 AD2524UB 24V Blower Cooling fan laptop",
    "LAPTOP CPU COOLER FAN FOR HP 250 G8 / 255 G8 Notebook PC",
  ];
  const external = [
    "Quiet Laptop Cooling Pad Octopus Air Cooling Bracket Notebook Cooler Stand",
    "Classone M40 Gaming Laptop Soğutucu Notebook Standı, Mavi LED, 2 Fan",
    "Foldable Slim Fans Cooling Pad For Laptop",
    "Laptop Cooler Base Stand Foldable Cooling Fan",
  ];

  it.each(["laptop soğutucu", "notebook soğutucu"])("demotes internal fans for '%s'", (query) => {
    for (const title of internal) expect(out(query, title)).not.toBe("main");
    for (const title of external) expect(out(query, title)).toBe("main");
  });

  it.each(["laptop fanı", "laptop cpu fan", "laptop işlemci soğutucu"])(
    "does not block internal fans for '%s'",
    (query) => {
      for (const title of internal) expect(out(query, title)).toBe("main");
    },
  );
});
