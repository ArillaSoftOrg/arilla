import { describe, expect, it } from "vitest";
import {
  buildDataLayerPush,
  consentBootstrapScript,
  consentModeState,
  GTM_PARAM_KEYS,
  parseClarityId,
  parseGtmId,
} from "./gtm.ts";

describe("gtm ids", () => {
  it("accepts the configured ids and rejects junk", () => {
    expect(parseGtmId("GTM-WQ95FXS9")).toBe("GTM-WQ95FXS9");
    expect(parseGtmId("G-ZXVZ2HG58K")).toBeNull();
    expect(parseGtmId("'); alert(1)//")).toBeNull();
    expect(parseClarityId("zh78e7c34p")).toBe("zh78e7c34p");
    expect(parseClarityId("x'y")).toBeNull();
  });
});

describe("consent mode", () => {
  it("keeps ad signals denied permanently", () => {
    expect(consentModeState(true)).toEqual({
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "granted",
    });
  });
  it("defaults to denied with wait_for_update and applies a prior grant before GTM", () => {
    const denied = consentBootstrapScript(false);
    expect(denied).toContain('"wait_for_update":500');
    expect(denied).not.toContain('"update"');
    const granted = consentBootstrapScript(true);
    expect(granted).toContain('"update"');
    expect(granted.indexOf('"default"')).toBeLessThan(granted.indexOf('"update"'));
  });
});

describe("buildDataLayerPush", () => {
  it("always carries all 9 keys, unused ones null", () => {
    const push = buildDataLayerPush("select_category", { category_name: "Ayakkabı" });
    expect(Object.keys(push ?? {}).sort()).toEqual(["event", ...GTM_PARAM_KEYS].sort());
    expect(push?.search_term).toBeNull();
    expect(push?.item_id).toBeNull();
    expect(push?.category_name).toBe("Ayakkabı");
  });
  it("does not leak earlier params: the next push resets them", () => {
    const a = buildDataLayerPush("sign_up", { method: "google" });
    const b = buildDataLayerPush("select_category", { category_name: "Ayakkabı" });
    expect(a?.method).toBe("google");
    expect(b?.method).toBeNull();
  });
  it("never carries the search text, even if a caller passes it", () => {
    const push = buildDataLayerPush("search", { search_term: "0532 123 45 67" } as never);
    expect(push?.event).toBe("search");
    expect(push?.search_term).toBeNull();
  });
  it("sends no event for a bad item id", () => {
    expect(buildDataLayerPush("view_item", { item_id: "bad id!" })).toBeNull();
  });
  it("drops params outside the event's allow-list", () => {
    const push = buildDataLayerPush("login", { method: "email", search_term: "x" } as never);
    expect(push?.search_term).toBeNull();
  });
});
