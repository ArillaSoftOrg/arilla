import { describe, expect, it } from "vitest";
import { asksAboutShown, shownAnswer } from "./advise-shown.ts";
import type { AdvisorView } from "./advisor/validate.ts";
import { parseAnswerReferences } from "./answer-refs.ts";
import type { SnapshotRow } from "./turn-store.ts";

const shown = ["Logitech K270 Kablosuz Klavye", "Logitech MK345 Set"];

describe("asksAboutShown (decision 0356)", () => {
  it("sends a selection question about the shown list to the advisor", () => {
    expect(asksAboutShown({ wantsAdvice: true, compare: null, shown })).toBe(true);
    expect(asksAboutShown({ wantsAdvice: false, compare: { models: [] }, shown })).toBe(true);
    expect(
      asksAboutShown({ wantsAdvice: false, compare: { models: ["Logitech K270"] }, shown }),
    ).toBe(true);
  });

  it("keeps research for models that are not on screen", () => {
    expect(
      asksAboutShown({ wantsAdvice: false, compare: { models: ["Akko Air 01"] }, shown }),
    ).toBe(false);
    expect(asksAboutShown({ wantsAdvice: false, compare: null, shown })).toBe(false);
    expect(asksAboutShown({ wantsAdvice: true, compare: null, shown: [] })).toBe(false);
  });
});

describe("shownAnswer", () => {
  it("links picks to their snapshot position, also beyond the eighth row", () => {
    const items = Array.from({ length: 20 }, (_, i) => ({ productId: 100 + i, rank: i + 1 }));
    const snapshot = {
      turnId: "11111111-1111-4111-8111-111111111111",
      viewKey: "secilen:1",
      items,
    } as unknown as SnapshotRow;
    const view = {
      summary: "Kısa özet.",
      picks: [{ productId: 114, title: "Model X", label: "Öne çıkan", reason: "Gerekçe." }],
      notes: [],
      advice: null,
      followUps: [],
    } as unknown as AdvisorView;
    const { message, answer } = shownAnswer(view, snapshot);
    expect(message).toContain("**Öne çıkan:** Model X. Gerekçe.");
    expect(parseAnswerReferences(answer)?.refs).toEqual([{ ref: "p15", productId: 114, rank: 15 }]);
  });
});
