import { describe, expect, it } from "vitest";
import { MAX_PRICE_AGE_DAYS, SCHEDULED_SOURCES } from "./schedule.ts";
import {
  COLLECTION_SOURCES,
  collectionSourceDef,
  enabledCollectionSources,
  isBrowserMethod,
  isSourceFlagEnabled,
} from "./sources.ts";

describe("kaynak kaydi (karar 0230)", () => {
  it("has unique ids and a template kind per source", () => {
    const ids = COLLECTION_SOURCES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(collectionSourceDef("hepsiburada")?.templateKind).toBe("queries");
    expect(collectionSourceDef("trendyol")?.templateKind).toBe("urls");
    expect(collectionSourceDef("yok")).toBeNull();
  });

  it("keeps the env flag gate: only flagged sources need their flag", () => {
    expect(isSourceFlagEnabled("hepsiburada", {})).toBe(true);
    expect(isSourceFlagEnabled("trendyol", {})).toBe(false);
    expect(isSourceFlagEnabled("n11", {})).toBe(false);
    expect(isSourceFlagEnabled("trendyol", { TRENDYOL_COLLECTION_ENABLED: " TRUE " })).toBe(true);
    expect(enabledCollectionSources({}).map((s) => s.id)).toEqual(["hepsiburada"]);
    expect(
      enabledCollectionSources({ TRENDYOL_COLLECTION_ENABLED: "true" }).map((s) => s.id),
    ).toEqual(["hepsiburada", "trendyol"]);
  });

  it("derives freshness and scheduled sources from the registry", () => {
    expect(MAX_PRICE_AGE_DAYS).toEqual({
      hepsiburada: 8,
      trendyol: 8,
      n11: 8,
      pttavm: 8,
      pazarama: 8,
      gratis: 8,
      rossmann: 8,
    });
    expect(SCHEDULED_SOURCES).toEqual([
      "hepsiburada",
      "trendyol",
      "n11",
      "pttavm",
      "pazarama",
      "gratis",
      "rossmann",
    ]);
    expect(isBrowserMethod("server_api")).toBe(false);
    expect(isBrowserMethod("server_feed")).toBe(false);
  });
});
