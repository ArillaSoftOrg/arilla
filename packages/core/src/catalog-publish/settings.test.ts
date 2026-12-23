import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CATALOG_PUBLISH_LIMIT_MAX,
  CATALOG_PUBLISH_LIMIT_MIN,
  CatalogPublishSettingsValidationError,
  parseCatalogPublishLimit,
} from "./settings.ts";

describe("parseCatalogPublishLimit (karar 0231)", () => {
  it("rakam dizgisini ve binlik ayırıcılı yazımı kabul eder", () => {
    expect(parseCatalogPublishLimit("1000000")).toBe(1_000_000);
    expect(parseCatalogPublishLimit("1.000.000")).toBe(1_000_000);
    expect(parseCatalogPublishLimit(" 2 500 000 ")).toBe(2_500_000);
    expect(parseCatalogPublishLimit(300_000)).toBe(300_000);
  });

  it("sınır dışını, ondalığı, eksiyi ve metni reddeder", () => {
    for (const bad of ["999", "5000001", "1,5", "-1000", "abc", "", 12.5, null, undefined, {}]) {
      expect(() => parseCatalogPublishLimit(bad)).toThrow(CatalogPublishSettingsValidationError);
    }
  });

  it("sınırlar migration CHECK'i ve Python ile aynı", () => {
    const migration = readFileSync(
      new URL("../../../db/migrations/0126_catalog_publish_setting.sql", import.meta.url),
      "utf8",
    );
    expect(migration).toContain(
      `publish_limit BETWEEN ${CATALOG_PUBLISH_LIMIT_MIN} AND ${CATALOG_PUBLISH_LIMIT_MAX}`,
    );
    const auto = readFileSync(
      new URL("../../../../services/ingest/catalog_build/auto.py", import.meta.url),
      "utf8",
    );
    expect(auto).toContain("PUBLISH_LIMIT_MIN = 1_000\n");
    expect(auto).toContain("PUBLISH_LIMIT_MAX = 5_000_000\n");
  });
});
