import { describe, expect, it } from "vitest";
import type { CatalogAdequacy, CatalogVerdict } from "./live-adequacy.ts";
import { decideLiveSearch, type LiveDecisionInput } from "./live-decision.ts";

const adequacy = (verdict: CatalogVerdict): CatalogAdequacy => ({
  verdict,
  reasons: [],
  metrics: {
    mode: "results",
    total: 0,
    exact: 0,
    qualifying: 0,
    strongQualifying: 0,
    accessoryOrPart: 0,
    uncertain: 0,
    accessoryShare: 0,
    hardRelaxed: 0,
    softRelaxed: 0,
    nearMiss: 0,
    overBudget: 0,
    unpricedWithBudget: 0,
    outOfStock: 0,
    droppedForPrice: 0,
    truncated: false,
  },
});

const base = (over: Partial<LiveDecisionInput> = {}): LiveDecisionInput => ({
  adequacy: adequacy("inadequate"),
  trigger: "auto",
  liveAvailable: true,
  requestKeySeen: false,
  conversationLiveCalls: 0,
  conversationLiveCap: 3,
  ...over,
});

describe("decideLiveSearch (deterministik karar tablosu)", () => {
  it("otomatik: YALNIZ katalog yetersizse canlı kullanılır", () => {
    expect(decideLiveSearch(base({ adequacy: adequacy("inadequate") }))).toEqual({
      use: true,
      reason: "catalog_inadequate",
    });
    expect(decideLiveSearch(base({ adequacy: adequacy("thin") }))).toEqual({
      use: false,
      reason: "catalog_thin",
    });
    expect(decideLiveSearch(base({ adequacy: adequacy("adequate") }))).toEqual({
      use: false,
      reason: "catalog_adequate",
    });
  });

  it("kesilmiş (unknown) katalog canlı çağrıyla örtülmez: katalog yeniden denenir", () => {
    expect(decideLiveSearch(base({ adequacy: adequacy("unknown") }))).toEqual({
      use: false,
      reason: "catalog_unknown",
    });
  });

  it("kullanıcı açıkça isterse yeterli katalogda bile kullanılır", () => {
    for (const verdict of ["adequate", "thin", "unknown", "inadequate"] as const) {
      expect(
        decideLiveSearch(base({ adequacy: adequacy(verdict), trigger: "user_request" })),
      ).toEqual({
        use: true,
        reason: "user_request",
      });
    }
  });

  it("canlı erişilemezse (bayrak/hukuki onay/plan/kredi) HER durumda kullanılmaz", () => {
    for (const trigger of ["auto", "user_request"] as const) {
      expect(decideLiveSearch(base({ liveAvailable: false, trigger }))).toEqual({
        use: false,
        reason: "live_unavailable",
      });
    }
  });

  it("aynı istek zaten yapıldıysa tekrar çağrılmaz (gereksiz çağrı önleme)", () => {
    for (const trigger of ["auto", "user_request"] as const) {
      expect(decideLiveSearch(base({ requestKeySeen: true, trigger }))).toEqual({
        use: false,
        reason: "already_requested",
      });
    }
  });

  it("sohbet başına tavan dolunca kullanıcı isteği dahil kullanılmaz", () => {
    expect(decideLiveSearch(base({ conversationLiveCalls: 3 }))).toEqual({
      use: false,
      reason: "conversation_cap",
    });
    expect(decideLiveSearch(base({ conversationLiveCalls: 3, trigger: "user_request" }))).toEqual({
      use: false,
      reason: "conversation_cap",
    });
    expect(decideLiveSearch(base({ conversationLiveCalls: 2 })).use).toBe(true);
  });

  it("öncelik: erişilemez > zaten istendi > tavan > kullanıcı isteği", () => {
    const all = base({
      liveAvailable: false,
      requestKeySeen: true,
      conversationLiveCalls: 9,
      trigger: "user_request",
    });
    expect(decideLiveSearch(all).reason).toBe("live_unavailable");
    expect(decideLiveSearch({ ...all, liveAvailable: true }).reason).toBe("already_requested");
    expect(decideLiveSearch({ ...all, liveAvailable: true, requestKeySeen: false }).reason).toBe(
      "conversation_cap",
    );
  });

  it("deterministik: aynı girdi aynı karar", () => {
    const input = base({ adequacy: adequacy("thin"), trigger: "user_request" });
    expect(decideLiveSearch(input)).toEqual(decideLiveSearch({ ...input }));
  });
});
