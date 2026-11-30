import { describe, expect, it } from "vitest";
import { BUILTIN_RULE_SNAPSHOT } from "./builtin.ts";
import {
  allClausePatterns,
  fromCompiled,
  snapshotHash,
  toCompiled,
  validateSnapshot,
} from "./repository.ts";
import type { RuleSnapshot } from "./types.ts";

describe("kural seti dogrulama ve ozet", () => {
  it("yerlesik set gecerli; desenler JS'de derlenir", () => {
    expect(validateSnapshot(BUILTIN_RULE_SNAPSHOT)).toEqual([]);
    const patterns = allClausePatterns(BUILTIN_RULE_SNAPSHOT);
    expect(patterns.length).toBeGreaterThan(50);
    for (const p of patterns) expect(() => new RegExp(p)).not.toThrow();
  });

  it("ozet surum ve siradan bagimsiz, icerige duyarli", () => {
    const reordered: RuleSnapshot = {
      ...BUILTIN_RULE_SNAPSHOT,
      version: 9,
      source: "db",
      rules: [...BUILTIN_RULE_SNAPSHOT.rules].reverse(),
    };
    expect(snapshotHash(reordered)).toBe(snapshotHash(BUILTIN_RULE_SNAPSHOT));
    const changed: RuleSnapshot = {
      ...BUILTIN_RULE_SNAPSHOT,
      rules: BUILTIN_RULE_SNAPSHOT.rules.map((r, i) =>
        i === 0 ? { ...r, behavior: "hard_exclude" } : r,
      ),
    };
    expect(snapshotHash(changed)).not.toBe(snapshotHash(BUILTIN_RULE_SNAPSHOT));
  });

  it("derlenmis icerik gidis-donus; bozuk icerik null", () => {
    const back = fromCompiled(4, toCompiled(BUILTIN_RULE_SNAPSHOT));
    expect(back).toMatchObject({ version: 4, source: "db" });
    expect(back?.rules).toHaveLength(BUILTIN_RULE_SNAPSHOT.rules.length);
    expect(fromCompiled(4, { schema: 2 })).toBeNull();
    expect(fromCompiled(4, null)).toBeNull();
  });

  it("gecersiz set: eksik sinif, kosullu esik, cakisma, global zayif sinif", () => {
    const base = BUILTIN_RULE_SNAPSHOT;
    const bad: RuleSnapshot = {
      ...base,
      rules: [
        ...base.rules,
        { id: "x1", typeId: "vacuum", classId: "yok", behavior: "soft_penalty" },
        { id: "x2", typeId: "sofa", classId: "filter", behavior: "conditional_exclude" },
        { id: "x3", typeId: null, classId: "filter", behavior: "soft_penalty" },
      ],
      classes: [
        ...base.classes,
        {
          id: "sofa_self",
          kind: "cover",
          surfaces: [{ text: "koltuk", lang: "tr", match: "stem", strength: "weak" }],
        },
      ],
    };
    const withConflict: RuleSnapshot = {
      ...bad,
      rules: [
        ...bad.rules,
        { id: "x4", typeId: "sofa", classId: "sofa_self", behavior: "soft_penalty" },
      ],
    };
    const issues = validateSnapshot(withConflict).join(" | ");
    expect(issues).toContain("kural sinifi yok: vacuum:yok");
    expect(issues).toContain("kosullu kuralda esik yok: sofa:filter");
    expect(issues).toContain("global kural guclu yuzey ister: *:filter");
    expect(issues).toContain("cakisma: sofa:sofa_self/koltuk");
  });
});

describe("sayac yazimi", () => {
  it("sayac varken trafik beklemeden zamanlayiciyla yazilir", async () => {
    const { vi } = await import("vitest");
    const { countRulePlan, syncRuleSnapshot, RULE_SYNC_INTERVAL_MS } = await import(
      "./repository.ts"
    );
    const { ruleplanFor } = await import("./guard.ts");
    vi.useFakeTimers();
    try {
      const execute = vi.fn(async () => ({ rows: [] as unknown[] }));
      const db = { execute, select: vi.fn() } as unknown as Parameters<typeof syncRuleSnapshot>[0];
      // Senkron denetimi aralik icinde: yalniz veritabani tutamacini kaydeder, sorgu atmaz.
      await syncRuleSnapshot(db, () => 0);
      await syncRuleSnapshot(db, () => RULE_SYNC_INTERVAL_MS - 1);
      execute.mockClear();
      countRulePlan(ruleplanFor("kılıf olmayan telefon"), "text");
      expect(execute).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(execute).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
