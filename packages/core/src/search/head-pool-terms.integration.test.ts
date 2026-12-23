import { expect, it } from "vitest";
import { getTestDb } from "../test-db.ts";
import { headPoolTerms } from "./head-pool.ts";

it("puts extra terms first, dedups and keeps the limit", async () => {
  const terms = await headPoolTerms(getTestDb(), {
    extraTerms: ["Laptop", "akıllı saat", "laptop"],
    limit: 5,
  });
  expect(terms[0]).toBe("laptop");
  expect(terms).not.toContain("akıllı saat");
  expect(new Set(terms).size).toBe(terms.length);
  expect(terms.length).toBeLessThanOrEqual(5);
});
