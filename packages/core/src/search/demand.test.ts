import type { Database } from "@arilla/db";
import { describe, expect, it } from "vitest";
import { demandKey, isUnanswered, recordProductDemand } from "./demand.ts";

const untouched = {
  transaction: () => {
    throw new Error("database must not be used");
  },
} as unknown as Database;

describe("product demand", () => {
  it("keeps product text", () => {
    expect(demandKey("  Mavi Bol Kesim KOT ")).toBe("mavi bol kesim kot");
  });

  it("drops personal, secret-like, empty and oversized text", () => {
    for (const query of [
      "ali@example.com kulaklık",
      "0532 123 45 67",
      "https://example.com/urun",
      "tc 12345678901",
      "ab",
      "500",
      "kulaklık ".repeat(20),
    ]) {
      expect(demandKey(query), query).toBeNull();
    }
  });

  it("counts near matches and empty results, not timeouts", () => {
    expect(isUnanswered({ mode: "empty", trace: {} })).toBe(true);
    expect(isUnanswered({ mode: "fallback", trace: { truncated: false } })).toBe(true);
    expect(isUnanswered({ mode: "results", trace: {} })).toBe(false);
    expect(isUnanswered({ mode: "empty", trace: { truncated: true } })).toBe(false);
  });

  it("is off unless the flag says on", async () => {
    expect(await recordProductDemand(untouched, "tost makinesi", {})).toBe("skipped");
  });

  it("never throws", async () => {
    expect(await recordProductDemand(untouched, "tost makinesi", { PRODUCT_DEMAND: "on" })).toBe(
      "failed",
    );
  });
});
