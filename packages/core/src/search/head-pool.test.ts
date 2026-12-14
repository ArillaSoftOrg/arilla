import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import {
  candidateCtes,
  headPoolCondition,
  headPoolKey,
  headPoolMode,
  headPoolSoftAccessoryPattern,
  isHeadPoolFresh,
  resetHeadPoolFreshCache,
} from "./text-match.ts";

const dialect = new PgDialect();
const render = (slots: string[][], filters = {}, options = {}) =>
  dialect.sqlToQuery(candidateCtes(slots, filters, options)).sql;

describe("head pool key (decision 0236)", () => {
  it("is stable, order independent and changes with the condition", () => {
    expect(headPoolKey(["kulaklik", "headphone"])).toBe(headPoolKey(["headphone", "kulaklik"]));
    expect(headPoolKey(["kulaklik"])).toMatch(/^[0-9a-f]{16}$/);
    expect(headPoolKey(["kulaklik"])).not.toBe(headPoolKey(["canta"]));
    expect(headPoolKey(["kulaklik"], { brandIds: [3], categoryIds: [] })).not.toBe(
      headPoolKey(["kulaklik"]),
    );
    expect(headPoolCondition(["kulaklik"])).toContain("kulakl");
  });

  it("is off unless SEARCH_HEAD_POOL=on", () => {
    expect(headPoolMode({})).toBe("off");
    expect(headPoolMode({ SEARCH_HEAD_POOL: "shadow" })).toBe("off");
    expect(headPoolMode({ SEARCH_HEAD_POOL: "on" })).toBe("on");
  });
});

describe("candidateCtes with a head pool key", () => {
  const key = headPoolKey(["kulaklik"]);

  it("leaves the SQL unchanged without a key", () => {
    expect(render([["kulaklik"]])).not.toContain("search_head_pool");
  });

  it("reads only the pool for a pure head query with a known fresh key", () => {
    const text = render([["kulaklik"]], {}, { headPoolKey: key });
    expect(text).toContain("search_head_pool hp");
    expect(text).toContain("ORDER BY hp.rank");
    // 0236 eki: koruma dali (NOT EXISTS) yok; planlayiciyi kotu plana itiyordu.
    expect(text).not.toContain("search_head_pool_key");
    expect(text).not.toContain("<% ");
  });

  it("does not use the pool when the query adds conditions or has several slots", () => {
    expect(render([["kulaklik"]], { color: ["siyah"] }, { headPoolKey: key })).not.toContain(
      "search_head_pool",
    );
    expect(
      render([["kulaklik"]], { category_path: "elektronik" }, { headPoolKey: key }),
    ).not.toContain("search_head_pool");
    expect(
      render([["kulaklik"]], {}, { headPoolKey: key, requiredTitlePatterns: ["sunger"] }),
    ).not.toContain("search_head_pool");
  });

  it("adds a pool branch for a qualified head noun and keeps the strict branch", () => {
    const text = render([["kablosuz"], ["kulaklik"]], {}, { headPoolKey: key });
    expect(text).toContain("search_head_pool hp");
    expect(text).toContain("hp.key_hash");
    expect(text).toContain("ORDER BY hp.rank");
    // Siki dal (siralamasiz LIMIT) yerinde: havuz yalniz ek aday.
    expect(text.split("UNION ALL").length).toBeGreaterThan(2);
    expect(
      render([["kablosuz"], ["kulaklik"]], { color: ["siyah"] }, { headPoolKey: key }),
    ).not.toContain("search_head_pool");
    expect(render([["kablosuz"], ["kulaklik"]], {})).not.toContain("search_head_pool");
  });
});

describe("soft accessory demotion in the pool order (decision 0236 addendum)", () => {
  it("never demotes the head noun itself", () => {
    const bag = headPoolSoftAccessoryPattern(["canta", "bag"]) ?? "";
    expect(bag).not.toMatch(/\|canta\||\|cantasi\||\|bag\|/);
    expect(headPoolSoftAccessoryPattern(["kilif"]) ?? "").not.toContain("kilif");
  });

  it("demotes parts and cases for a main product head", () => {
    const drill = headPoolSoftAccessoryPattern(["matkap", "drill"]) ?? "";
    expect(drill.startsWith(String.raw`^for |\m(`)).toBe(true);
    expect(drill.endsWith(String.raw`)\M`)).toBe(true);
    expect(drill).toContain("chuck");
    expect(drill).toContain("carrying");
  });
});

describe("fresh pool cache (decision 0236 addendum)", () => {
  it("treats unknown keys as not fresh until loaded", () => {
    resetHeadPoolFreshCache();
    expect(isHeadPoolFresh(headPoolKey(["kulaklik"]))).toBe(false);
  });
});

describe("head pool error summary (plan A)", () => {
  it("reports class, SQLSTATE and a short message", async () => {
    const { headPoolErrorSummary } = await import("./head-pool.ts");
    const error = Object.assign(new Error("Failed query"), {
      cause: { code: "57014", message: "canceling statement due to statement timeout" },
    });
    expect(headPoolErrorSummary(error)).toBe(
      "Error 57014 canceling statement due to statement timeout",
    );
    expect(headPoolErrorSummary("x")).toBe("unknown");
  });
});
