import { describe, expect, it } from "vitest";

import type { LexiconEntry } from "./lexicon.ts";
import { BUILTIN_RULE_SNAPSHOT as S } from "./rules/builtin.ts";
import { titleOutcome } from "./rules/classify.ts";
import { planQuery } from "./rules/plan.ts";
import { titleHead } from "./rules/title-head.ts";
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

describe("cooling parts and seller prefixes (decision 0298)", () => {
  const out = (q: string, title: string) => titleOutcome(title, planQuery(q, S), S);
  // 13 Ara gercek sohbet ciktisindan basliklar.
  const noise = [
    "New CPU+GPU Cooling 5V Fan for Dell Alienware 17 R4 17 R5 Series Game Laptop",
    "Well Made-CPU+ GPU Cooling Fan Set For DELL Precision 17 7730",
    "N+ New CPU GPU Cooler Fan Heatsink For MSI GS65",
    "D+New Laptop CPU Cooling Fan for Intel NUC7",
    "s+CPU Cooling Fan Intended for Dell Latitude E5440",
    "AICICE M4 Thermal Grease 11.8W/mK Thermal Compound For CPU GPU Laptop",
    "0.5mm Silicone Pad Heatsink Thermal Pad Blue Cooling Pad for Laptop CPU GPU",
    "10/30/50pcs Video Game Gamepad Graffiti Stickers Cool Laptop",
    "Zeiron Legacy X7 Ryzen 5 5500 RTX 3050 Sıvı Soğutmalı Oyuncu Masaüstü Bilgisayarı",
  ];
  const coolers = [
    "Classone M40 Gaming Laptop Soğutucu Notebook Standı, Mavi LED, 2 Fan",
    "D13 Semiconductor Game Laptop Cooling Pad 8 Angles Adjustable Foldable",
    "MEMO FL08 7 Angle Adjustable Notebook Powerful Fan Cooling Pad for 14-19'' Game Laptop",
    "T619 Laptop Stand Dual Fan Cooling Bracket Metal Heatsink",
  ];

  it("demotes parts, stickers and desktops for an external cooler query", () => {
    for (const title of noise) expect(out("laptop soğutucu", title), title).not.toBe("main");
    for (const title of coolers) expect(out("laptop soğutucu", title), title).toBe("main");
  });

  it("does not demote a thermal paste request", () => {
    expect(out("laptop termal macun", noise[5] as string)).toBe("main");
  });

  it("keeps bundle cutting for attached accessories", () => {
    expect(titleHead("iPhone 15+Kılıf")).not.toContain("kilif");
    expect(titleHead("D+New Laptop CPU Cooling Fan")).toContain("cooling fan");
    expect(titleHead("Well Made-CPU+ GPU Cooling Fan")).toContain("cooling fan");
  });
});
