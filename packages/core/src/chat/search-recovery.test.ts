import { describe, expect, it } from "vitest";
import type { LexiconEntry } from "../search/lexicon.ts";
import {
  type CriteriaEvidence,
  coreQuery,
  explicitCriteria,
  satisfiesAll,
} from "./explicit-criteria.ts";
import { failureFromVersions, isSearchRecoveryEnabled, nextStrategy } from "./search-recovery.ts";

const LEXICON: LexiconEntry[] = [
  { kind: "color", surface: "sarı", normalized: "yellow", weight: 1 },
  { kind: "color", surface: "mor", normalized: "purple", weight: 1 },
];
const doc = (title: string, facts: string[] = []): CriteriaEvidence => ({
  title,
  brandName: null,
  facts,
});

describe("nextStrategy (decision 0346)", () => {
  it("never repeats the strategy that just failed", () => {
    expect(nextStrategy({ reason: "incomplete", attempt: 1, tried: ["standard"] })).toBe("patient");
    expect(nextStrategy({ reason: "incomplete", attempt: 2, tried: ["standard", "patient"] })).toBe(
      "narrow",
    );
    expect(nextStrategy({ reason: "search_timeout", attempt: 1, tried: ["standard"] })).toBe(
      "narrow",
    );
  });
  it("repeats the same strategy only for a service error", () => {
    expect(nextStrategy({ reason: "service_error", attempt: 1, tried: ["standard"] })).toBe(
      "standard",
    );
  });
  it("stops after the attempt cap", () => {
    expect(
      nextStrategy({ reason: "service_error", attempt: 3, tried: ["standard", "standard"] }),
    ).toBeNull();
  });
  it("reads old rows without recovery fields as one unfinished standard attempt", () => {
    expect(failureFromVersions({})).toEqual({
      reason: "incomplete",
      attempt: 1,
      tried: ["standard"],
    });
    expect(failureFromVersions(null).attempt).toBe(1);
  });
  it("is on unless switched off", () => {
    expect(isSearchRecoveryEnabled({})).toBe(true);
    expect(isSearchRecoveryEnabled({ CHAT_SEARCH_RECOVERY: "off" })).toBe(false);
  });
});

describe("explicit criteria (decision 0346)", () => {
  const band = explicitCriteria({ attributes: { form: "loop" }, colors: ["sarı"] }, LEXICON);

  it("removing a word from the query keeps it as a criterion", () => {
    expect(coreQuery("sarı direnç bandı loop", band)).toBe("direnç bandı");
    expect(satisfiesAll(band, doc("Direnç Bandı 5 kg Beyaz"))).toBe(false);
    expect(satisfiesAll(band, doc("Direnç Bandı Sarı"))).toBe(false);
    expect(satisfiesAll(band, doc("Loop Direnç Bandı Sarı"))).toBe(true);
  });
  it("accepts proof from catalog color and normalized attributes, in either language", () => {
    expect(satisfiesAll(band, doc("Direnç Bandı", ["yellow", "Loop"]))).toBe(true);
  });
  it("tolerates Turkish suffixes but not lookalikes or negation", () => {
    const leather = explicitCriteria({ attributes: { malzeme: "deri" }, colors: [] }, LEXICON);
    expect(satisfiesAll(leather, doc("Deriden Cüzdan"))).toBe(true);
    expect(satisfiesAll(leather, doc("Derin Dondurucu"))).toBe(false);
    expect(satisfiesAll(leather, doc("Derisiz Kemer"))).toBe(false);
  });
  it("compares measures exactly, with or without a space", () => {
    const storage = explicitCriteria({ attributes: { depolama: "128 GB" }, colors: [] }, LEXICON);
    expect(satisfiesAll(storage, doc("iPhone 15 128GB"))).toBe(true);
    expect(satisfiesAll(storage, doc("iPhone 15 256 GB"))).toBe(false);
    expect(coreQuery("iphone 15 128 gb", storage)).toBe("iphone 15");
  });
  it("one of several requested colors is enough", () => {
    const either = explicitCriteria({ attributes: {}, colors: ["sarı", "mor"] }, LEXICON);
    expect(satisfiesAll(either, doc("Purple Lamp"))).toBe(true);
    expect(satisfiesAll(either, doc("Beyaz Lamba"))).toBe(false);
  });
  it("does not search without a product name", () => {
    expect(coreQuery("sarı loop", band)).toBeNull();
    expect(coreQuery("direnç bandı", band)).toBeNull();
  });
});
