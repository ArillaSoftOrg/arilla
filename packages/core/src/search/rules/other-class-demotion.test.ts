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

describe("bare device demotion in accessory mode (karar 0299)", () => {
  it("adds one demote clause that spares titles carrying the requested class word", () => {
    const off = planQuery("laptop çantası", BUILTIN_RULE_SNAPSHOT);
    const on = planQuery("laptop çantası", BUILTIN_RULE_SNAPSHOT, { demoteBareDevice: true });
    expect(on.mode).toBe("accessory");
    expect(on.ruleIds).toContain("quality:bare_device");
    expect(off.ruleIds).not.toContain("quality:bare_device");
    expect(on.exclude).toEqual([]);
    const clause = on.demote.find((c) => c.unless !== undefined);
    expect(clause).toBeDefined();
    const match = new RegExp(clause?.match ?? "");
    const unless = new RegExp(clause?.unless ?? "");
    const bare = "huawei matebook d16 core i5 13420h fhd";
    const bag = "women laptop backpack large capacity";
    expect(match.test(bare) && !unless.test(bare)).toBe(true);
    expect(match.test(bag) && !unless.test(bag)).toBe(false);
  });
});
