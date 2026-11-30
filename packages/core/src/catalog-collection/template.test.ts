import { describe, expect, it } from "vitest";
import { MAX_SCHEDULED_URLS } from "./schedule.ts";
import {
  expandTemplateUrls,
  MAX_TEMPLATE_EXPANDED_URLS,
  MAX_TEMPLATE_QUERY_LENGTH,
  normalizeTemplateQueries,
  normalizeTemplateUrls,
} from "./template.ts";

const LAPTOP = "https://www.trendyol.com/hp-laptop-x-b101849-c103108";
const PRODUCT = "https://www.trendyol.com/apple/iphone-16-pro-128-gb-p-123456789";

describe("normalizeTemplateUrls", () => {
  it("keeps limits in sync with the scheduler", () => {
    expect(MAX_TEMPLATE_EXPANDED_URLS).toBe(MAX_SCHEDULED_URLS);
  });

  it("accepts listing and product addresses, relative paths, comments and blank lines", () => {
    const { urls, issues } = normalizeTemplateUrls(
      ["# laptop", "", LAPTOP, "/lenovo-laptop-x-b102323-c103108", PRODUCT].join("\n"),
    );
    expect(issues).toEqual([]);
    expect(urls).toEqual([
      LAPTOP,
      "https://www.trendyol.com/lenovo-laptop-x-b102323-c103108",
      PRODUCT,
    ]);
  });

  it("drops tracking/query parameters but keeps a valid page number", () => {
    const { urls, issues } = normalizeTemplateUrls(
      [`${LAPTOP}?utm_source=x&sort=1`, `${LAPTOP}?pi=3&utm=a`, `${LAPTOP}?pi=1`].join("\n"),
    );
    expect(issues).toEqual([]);
    expect(urls).toEqual([LAPTOP, `${LAPTOP}?pi=3`]);
  });

  it("deduplicates", () => {
    expect(normalizeTemplateUrls(`${LAPTOP}\n${LAPTOP}?x=1\n${LAPTOP}`).urls).toEqual([LAPTOP]);
  });

  it("rejects search pages, other hosts, non-collectible paths and bad page numbers", () => {
    const { urls, issues } = normalizeTemplateUrls(
      [
        "https://www.trendyol.com/sr?q=macbook",
        "https://example.com/hp-laptop-x-b1-c2",
        "https://www.trendyol.com/hesabim",
        `${LAPTOP}?pi=0`,
        `${LAPTOP}?pi=abc`,
        `${LAPTOP}?pi=999`,
        "not a url at all %%",
      ].join("\n"),
    );
    expect(urls).toEqual([]);
    expect(issues.map((i) => i.reason)).toEqual([
      "search_unsupported",
      "not_trendyol",
      "not_collectible",
      "bad_page",
      "bad_page",
      "bad_page",
      "not_collectible",
    ]);
    expect(issues[0]?.line).toBe(1);
  });

  it("rejects over-long lines", () => {
    const { issues } = normalizeTemplateUrls(`${LAPTOP}?${"a".repeat(400)}`);
    expect(issues[0]?.reason).toBe("too_long");
  });
});

describe("expandTemplateUrls", () => {
  it("expands a page-less listing to 1..N pages and leaves products and paged urls alone", () => {
    const out = expandTemplateUrls([LAPTOP, PRODUCT, `${LAPTOP}?pi=7`], 3);
    expect(out).toEqual([LAPTOP, `${LAPTOP}?pi=2`, `${LAPTOP}?pi=3`, PRODUCT, `${LAPTOP}?pi=7`]);
  });

  it("is a no-op for one page per list", () => {
    expect(expandTemplateUrls([LAPTOP, PRODUCT], 1)).toEqual([LAPTOP, PRODUCT]);
  });

  it("never exceeds the scheduled url cap and has no duplicates", () => {
    const many = Array.from(
      { length: 300 },
      (_, i) => `https://www.trendyol.com/marka${i}-laptop-x-b${i}-c103108`,
    );
    const out = expandTemplateUrls(many, 10);
    expect(out.length).toBe(MAX_SCHEDULED_URLS);
    expect(new Set(out).size).toBe(out.length);
  });

  it("clamps the page count", () => {
    expect(expandTemplateUrls([LAPTOP], 99).length).toBe(10);
    expect(expandTemplateUrls([LAPTOP], 0).length).toBe(1);
  });
});

describe("normalizeTemplateQueries (karar 0230)", () => {
  it("trims, collapses spaces, skips blanks and comments, dedupes case-insensitively", () => {
    const { queries, issues } = normalizeTemplateQueries(
      ["# telefon", "", "  iPhone   16 ", "IPHONE 16", "IŞIKLI klavye", "ışıklı klavye"].join("\n"),
    );
    expect(issues).toEqual([]);
    expect(queries).toEqual(["iPhone 16", "IŞIKLI klavye"]);
  });

  it("rejects addresses and overlong lines with line numbers", () => {
    const long = "a".repeat(MAX_TEMPLATE_QUERY_LENGTH + 1);
    const { queries, issues } = normalizeTemplateQueries(
      ["laptop", "https://www.hepsiburada.com/ara?q=x", long, "www.x.com"].join("\n"),
    );
    expect(queries).toEqual(["laptop"]);
    expect(issues.map((i) => [i.line, i.reason])).toEqual([
      [2, "query_is_url"],
      [3, "query_too_long"],
      [4, "query_is_url"],
    ]);
  });
});
