import { describe, expect, it } from "vitest";
import { canonicalFacet } from "./facets.ts";
import {
  buildLedger,
  facetsKnownFromIntent,
  hasDelegated,
  isDelegation,
  isFacetKnown,
  isSettled,
} from "./ledger.ts";

const asked = (facet: string | null) => ({ type: "asked", facet }) as const;
const answer = (kind: "option" | "text" | "skip", text = "") =>
  ({ type: "answer", kind, text }) as const;

describe("preference ledger", () => {
  it("records answered, skipped and delegated facets separately", () => {
    const ledger = buildLedger([
      asked("type"),
      answer("option", "Dizüstü"),
      asked("use_case"),
      answer("skip"),
      asked("budget"),
      answer("option", "Fark etmez"),
    ]);
    expect(ledger.answered).toEqual(["type"]);
    expect(ledger.skipped).toEqual(["use_case"]);
    expect(ledger.delegated).toEqual(["budget"]);
    expect(hasDelegated(ledger)).toBe(true);
    expect(ledger.asked).toEqual(["type", "use_case", "budget"]);
  });

  it("treats an explicit handover as delegation even before any question, but not mere uncertainty", () => {
    expect(
      hasDelegated(buildLedger([answer("text", "yeni telefon alacağım, sen karar ver")])),
    ).toBe(true);
    expect(hasDelegated(buildLedger([answer("text", "ne alacağımdan emin değilim")]))).toBe(false);
    expect(hasDelegated(buildLedger([answer("text", "bilmiyorum ne alsam")]))).toBe(false);
  });

  it("never lets a settled facet be asked again, whatever its alias", () => {
    const ledger = buildLedger([asked("butce"), answer("skip")]);
    expect(isSettled(ledger, "budget")).toBe(true);
    expect(isSettled(ledger, "price")).toBe(true);
    expect(isSettled(ledger, "type")).toBe(false);
  });

  it("treats a free-text answer as answering the pending question", () => {
    const ledger = buildLedger([asked("use_case"), answer("text", "daha çok video kurgu")]);
    expect(ledger.answered).toEqual(["use_case"]);
  });

  it("detects delegation in typed Turkish phrases, with or without diacritics", () => {
    expect(isDelegation("Fark etmez")).toBe(true);
    expect(isDelegation("sen seç")).toBe(true);
    expect(isDelegation("bilmiyorum, öner")).toBe(true);
    expect(isDelegation("oyun için")).toBe(false);
    expect(isDelegation("")).toBe(false);
  });

  it("resets everything on a topic change", () => {
    const ledger = buildLedger([
      asked("type"),
      answer("skip"),
      { type: "topic_reset" },
      asked("style"),
    ]);
    expect(ledger.skipped).toEqual([]);
    expect(ledger.asked).toEqual(["style"]);
    expect(ledger.pending).toBe("style");
  });

  it("ignores an answer when no question was pending", () => {
    const ledger = buildLedger([answer("text", "kırmızı")]);
    expect(ledger.answered).toEqual([]);
  });

  it("knows facets already stated in the intent", () => {
    const intent = {
      brand: "nike",
      colors: ["siyah"],
      size: null,
      priceMin: null,
      priceMax: 5000,
      attributes: { usage: "koşu" },
    };
    expect(facetsKnownFromIntent(intent).sort()).toEqual(["brand", "budget", "color", "use_case"]);
    expect(isFacetKnown(buildLedger([]), intent, "purpose")).toBe(true);
    expect(isFacetKnown(buildLedger([]), intent, "type")).toBe(false);
    expect(facetsKnownFromIntent(null)).toEqual([]);
  });

  it("canonicalises generic aliases only", () => {
    expect(canonicalFacet("model_use_case")).toBe("use_case");
    expect(canonicalFacet("Butce")).toBe("budget");
    expect(canonicalFacet("something_new")).toBe("something_new");
  });
});
