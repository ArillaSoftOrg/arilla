import { describe, expect, it } from "vitest";
import { CLARIFY_POLICY_SET } from "./policy-set.ts";

const REQUIRED_DOMAINS = [
  "computer",
  "perfume",
  "furniture",
  "gift",
  "helmet",
  "shoes",
  "parts",
  "cosmetics",
] as const;

describe("clarification policy eval set (plan F2)", () => {
  it("has unique ids, non-empty queries and facets on every ask case", () => {
    const ids = CLARIFY_POLICY_SET.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of CLARIFY_POLICY_SET) {
      expect(item.q.trim().length).toBeGreaterThan(0);
      if (item.label === "ask") expect(item.facets?.length ?? 0).toBeGreaterThan(0);
      else expect(item.facets).toBeUndefined();
    }
  });

  it("covers every required domain with both labels", () => {
    for (const domain of REQUIRED_DOMAINS) {
      const items = CLARIFY_POLICY_SET.filter((item) => item.domain === domain);
      expect(
        items.some((item) => item.label === "ask"),
        domain,
      ).toBe(true);
      expect(
        items.some((item) => item.label === "search"),
        domain,
      ).toBe(true);
    }
  });

  it("keeps enough specific queries to measure unnecessary questions", () => {
    const search = CLARIFY_POLICY_SET.filter((item) => item.label === "search").length;
    const ask = CLARIFY_POLICY_SET.filter((item) => item.label === "ask").length;
    expect(search).toBeGreaterThanOrEqual(20);
    expect(ask).toBeGreaterThanOrEqual(20);
  });

  it("routes critical and ambiguous cases to human review, each with a reason", () => {
    const human = CLARIFY_POLICY_SET.filter((item) => item.review === "human");
    expect(human.length).toBeGreaterThanOrEqual(10);
    for (const item of human) expect(item.note?.length ?? 0).toBeGreaterThan(0);
    // "göster/listele", bütçe ya da marka tek başına netlik değildir: sette bu tür ask vakaları var.
    expect(CLARIFY_POLICY_SET.some((i) => i.label === "ask" && /göster|listele/.test(i.q))).toBe(
      true,
    );
    expect(CLARIFY_POLICY_SET.some((i) => i.label === "ask" && /tl altı/.test(i.q))).toBe(true);
  });
});
