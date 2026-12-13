import { describe, expect, it } from "vitest";
import { BUILTIN_RULE_SNAPSHOT } from "./builtin.ts";
import { planQuery } from "./plan.ts";

describe("other-class demotion in accessory mode (karar 0299)", () => {
  it("is off by default: accessory mode keeps typed rules inactive", () => {
    const plan = planQuery("telefon tutucu", BUILTIN_RULE_SNAPSHOT);
    expect(plan.mode).toBe("accessory");
    expect(plan.ruleIds.some((id) => id.endsWith(":other"))).toBe(false);
  });

  it("demotes (never excludes) classes the user did not ask for", () => {
    const plan = planQuery("telefon tutucu", BUILTIN_RULE_SNAPSHOT, { demoteOtherClasses: true });
    expect(plan.requested).toContain("holder");
    expect(plan.ruleIds.some((id) => id.endsWith(":other"))).toBe(true);
    expect(plan.demote.length).toBeGreaterThan(0);
    expect(plan.exclude).toEqual([]);
  });

  it("does not demote the requested class itself", () => {
    const plan = planQuery("telefon kılıfı", BUILTIN_RULE_SNAPSHOT, { demoteOtherClasses: true });
    expect(plan.requested).toContain("case");
    expect(plan.ruleIds.filter((id) => id.includes("case") && id.endsWith(":other"))).toEqual([]);
  });
});
