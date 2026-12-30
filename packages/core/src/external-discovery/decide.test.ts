import { describe, expect, it } from "vitest";
import type { CatalogAdequacy } from "../web-search/live-adequacy.ts";
import { decideLiveSearch } from "../web-search/live-decision.ts";
import {
  DEFAULT_DISCOVERY_POLICY,
  type DiscoveryInput,
  type DiscoveryPolicy,
  decideExternalDiscovery,
} from "./decide.ts";
import { assessLinkIdentity, type IdentityAssessment } from "./identity.ts";

const auto: DiscoveryPolicy = { ...DEFAULT_DISCOVERY_POLICY, autoEnabled: true };

function adequacy(
  verdict: CatalogAdequacy["verdict"],
  reasons: CatalogAdequacy["reasons"] = [],
): CatalogAdequacy {
  return {
    verdict,
    reasons,
    metrics: {
      mode: "results",
      total: 10,
      exact: 10,
      qualifying: verdict === "adequate" ? 6 : 0,
      strongQualifying: verdict === "adequate" ? 6 : 0,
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
      truncated: verdict === "unknown",
    },
  };
}

const found: IdentityAssessment = assessLinkIdentity({ same: 1, variants: 0, similar: 4 });
const similarOnly: IdentityAssessment = assessLinkIdentity({ same: 0, variants: 0, similar: 8 });
const nothing: IdentityAssessment = assessLinkIdentity({ same: 0, variants: 0, similar: 0 });

function input(over: Partial<DiscoveryInput> = {}): DiscoveryInput {
  return {
    source: "text",
    need: "product_search",
    explicitWebRequest: false,
    identity: null,
    adequacy: adequacy("adequate", ["adequate"]),
    availability: { shopping: true, grounding: true, autoQuota: null },
    guards: {
      turnAlreadyDecided: false,
      requestKeySeen: false,
      conversationCalls: 0,
      conversationCap: 3,
    },
    ...over,
  };
}

describe("açık internet talebi: mevcut koruma sırası aynen (decideLiveSearch ile eşdeğer)", () => {
  const bools = [false, true];
  for (const liveAvailable of bools) {
    for (const requestKeySeen of bools) {
      for (const capped of bools) {
        it(`kullanılabilir=${liveAvailable} yapıldı=${requestKeySeen} tavan=${capped}`, () => {
          const legacy = decideLiveSearch({
            adequacy: null,
            trigger: "user_request",
            liveAvailable,
            requestKeySeen,
            conversationLiveCalls: capped ? 3 : 0,
            conversationLiveCap: 3,
          });
          const decision = decideExternalDiscovery(
            input({
              explicitWebRequest: true,
              availability: { shopping: liveAvailable, grounding: true, autoQuota: false },
              guards: {
                turnAlreadyDecided: false,
                requestKeySeen,
                conversationCalls: capped ? 3 : 0,
                conversationCap: 3,
              },
            }),
          );
          expect(decision.provider === "shopping").toBe(legacy.use);
          expect(decision.trigger).toBe("user_request");
          // İlk engel eski gerekçeyle aynı sırada.
          const first = decision.blockedBy[0];
          if (!liveAvailable) expect(first).toBe("shopping_unavailable");
          else if (requestKeySeen) expect(first).toBe("already_requested");
          else if (capped) expect(first).toBe("conversation_cap");
          else expect(first).toBeUndefined();
        });
      }
    }
  }

  it("katalog yeterli ve kimlik bulunmuş olsa da açık talep Shopping'e gider; otomatik kota/politika etkilemez", () => {
    const decision = decideExternalDiscovery(
      input({
        explicitWebRequest: true,
        identity: found,
        availability: { shopping: true, grounding: true, autoQuota: false },
      }),
      DEFAULT_DISCOVERY_POLICY,
    );
    expect(decision).toMatchObject({
      provider: "shopping",
      trigger: "user_request",
      blockedBy: [],
    });
  });

  it("açık talep grounding'e düşmez: Shopping kapalıysa sağlayıcı yok (bugünkü davranış)", () => {
    const decision = decideExternalDiscovery(
      input({
        explicitWebRequest: true,
        availability: { shopping: false, grounding: true, autoQuota: null },
      }),
    );
    expect(decision.provider).toBe("none");
    expect(decision.candidateProvider).toBe("none");
  });
});

describe("rol ayrımı: araştırma = grounding, ürün bulma = Shopping", () => {
  it("yorum/inceleme/bilgi niyeti grounding'e gider, Shopping'e değil", () => {
    for (const need of ["web_research", "information"] as const) {
      const d = decideExternalDiscovery(input({ need, identity: nothing }), auto);
      expect(d).toMatchObject({ purpose: "research", provider: "grounding", trigger: "research" });
    }
  });

  it("araştırma niyetinde grounding yoksa sağlayıcı yok; Shopping'e kaydırılmaz", () => {
    const d = decideExternalDiscovery(
      input({
        need: "web_research",
        availability: { shopping: true, grounding: false, autoQuota: null },
      }),
      auto,
    );
    expect(d.provider).toBe("none");
    expect(d.blockedBy).toContain("grounding_unavailable");
  });

  it("açık ürün talebi araştırma niyetini ezer", () => {
    const d = decideExternalDiscovery(
      input({ need: "web_research", explicitWebRequest: true }),
      auto,
    );
    expect(d).toMatchObject({ purpose: "product", provider: "shopping", trigger: "user_request" });
  });

  it("tek sağlayıcı: hiçbir girdi iki sağlayıcıyı birlikte seçemez", () => {
    for (const need of [null, "product_search", "web_research", "web_product_search"] as const) {
      for (const identity of [null, found, similarOnly, nothing]) {
        for (const explicit of [false, true]) {
          const d = decideExternalDiscovery(
            input({ need, identity, explicitWebRequest: explicit }),
            auto,
          );
          expect(["none", "shopping", "grounding"]).toContain(d.provider);
        }
      }
    }
  });
});

describe("katalogdaki benzer ürünler birebir başarı değildir", () => {
  it("katalog yeterli ama istenen kimlik yok (yalnız benzerler): otomatik aday Shopping", () => {
    const d = decideExternalDiscovery(input({ identity: similarOnly }), auto);
    expect(d).toMatchObject({
      trigger: "identity_miss",
      provider: "shopping",
      similarOnly: true,
    });
    expect(d.reasons).toContain("similar_is_not_exact");
  });

  it("kimlik katalogda bulundu: dış arama yok", () => {
    const d = decideExternalDiscovery(input({ identity: found }), auto);
    expect(d).toMatchObject({ trigger: "none", provider: "none" });
    expect(d.reasons).toContain("identity_found_in_catalog");
  });

  it("belirli kimlik istenmedi ve katalog yeterli: dış arama yok", () => {
    const d = decideExternalDiscovery(input({ identity: null }), auto);
    expect(d).toMatchObject({ trigger: "none", provider: "none" });
    expect(d.reasons).toContain("no_identity_wanted");
  });

  it("katalog kesilmişse (unknown) kimlik kaçırma iddia edilmez", () => {
    const d = decideExternalDiscovery(
      input({ identity: nothing, adequacy: adequacy("unknown", ["catalog_truncated"]) }),
      auto,
    );
    expect(d.trigger).toBe("identity_miss");
    expect(d.provider).toBe("none");
    expect(d.blockedBy).toContain("catalog_unknown");
  });
});

describe("bütçe imkânsız ve genel yetersizlik (C-1 ölçümü)", () => {
  it("bütçeye uyan ürün yok: güvenilir tetik (C-1: kesinlik 1,00)", () => {
    const d = decideExternalDiscovery(
      input({ adequacy: adequacy("inadequate", ["no_qualifying_main", "budget_excludes"]) }),
      auto,
    );
    expect(d).toMatchObject({ trigger: "budget_impossible", provider: "shopping" });
  });

  it("genel yetersizlik tetiği kapalı: yalnız raporlanır (C-1: normal sorgularda duyarlılık 0/4)", () => {
    const d = decideExternalDiscovery(
      input({ adequacy: adequacy("inadequate", ["no_exact_match"]) }),
      auto,
    );
    expect(d.trigger).toBe("none");
    expect(d.provider).toBe("none");
    expect(d.broadWouldTrigger).toBe(true);
  });

  it("politika açarsa genel yetersizlik tetikler", () => {
    const d = decideExternalDiscovery(
      input({ adequacy: adequacy("inadequate", ["no_exact_match"]) }),
      { ...auto, broadAuto: true },
    );
    expect(d).toMatchObject({ trigger: "catalog_inadequate", provider: "shopping" });
  });

  it("thin ve unknown için otomatik çağrı yok", () => {
    for (const verdict of ["thin", "unknown"] as const) {
      const d = decideExternalDiscovery(
        input({ adequacy: adequacy(verdict, ["few_qualifying"]) }),
        auto,
      );
      expect(d.provider).toBe("none");
    }
  });
});

describe("sağlayıcı seçimi, yedek ve korumalar", () => {
  it("gölge/varsayılan politika: aday hesaplanır ama uygulanmaz (auto_disabled)", () => {
    const d = decideExternalDiscovery(input({ identity: nothing }), DEFAULT_DISCOVERY_POLICY);
    expect(d.candidateProvider).toBe("shopping");
    expect(d.provider).toBe("none");
    expect(d.blockedBy).toEqual(["auto_disabled"]);
  });

  it("Shopping yoksa ürün bulmada grounding yedek (politika izin verirse)", () => {
    const d = decideExternalDiscovery(
      input({
        identity: nothing,
        availability: { shopping: false, grounding: true, autoQuota: null },
      }),
      auto,
    );
    expect(d).toMatchObject({ provider: "grounding", candidateProvider: "grounding" });
    expect(d.reasons).toContain("grounding_fallback");
  });

  it("yedek kapalıysa sağlayıcı yok", () => {
    const d = decideExternalDiscovery(
      input({
        identity: nothing,
        availability: { shopping: false, grounding: true, autoQuota: null },
      }),
      { ...auto, groundingFallback: false },
    );
    expect(d.provider).toBe("none");
    expect(d.blockedBy).toContain("shopping_unavailable");
  });

  it("aynı tur için karar verildiyse (çift çağrı koruması) hiçbir sağlayıcı seçilmez", () => {
    const base = input({
      identity: nothing,
      guards: {
        turnAlreadyDecided: true,
        requestKeySeen: false,
        conversationCalls: 0,
        conversationCap: 3,
      },
    });
    expect(decideExternalDiscovery(base, auto).blockedBy).toContain("already_decided");
    expect(decideExternalDiscovery(base, auto).provider).toBe("none");
    expect(decideExternalDiscovery({ ...base, need: "web_research" }, auto).provider).toBe("none");
  });

  it("otomatik alt kotası doluysa otomatik çağrı yok, açık talep etkilenmez", () => {
    const quota = { shopping: true, grounding: true, autoQuota: false };
    const blocked = decideExternalDiscovery(
      input({ identity: nothing, availability: quota }),
      auto,
    );
    expect(blocked.blockedBy).toContain("auto_quota_exhausted");
    expect(blocked.provider).toBe("none");
    const explicit = decideExternalDiscovery(
      input({ identity: nothing, explicitWebRequest: true, availability: quota }),
      auto,
    );
    expect(explicit.provider).toBe("shopping");
  });

  it("sohbet tavanı ve aynı istek korumaları otomatik çağrıya da uygulanır", () => {
    const capped = decideExternalDiscovery(
      input({
        identity: nothing,
        guards: {
          turnAlreadyDecided: false,
          requestKeySeen: false,
          conversationCalls: 3,
          conversationCap: 3,
        },
      }),
      auto,
    );
    expect(capped.blockedBy).toContain("conversation_cap");
    const seen = decideExternalDiscovery(
      input({
        identity: nothing,
        guards: {
          turnAlreadyDecided: false,
          requestKeySeen: true,
          conversationCalls: 0,
          conversationCap: 3,
        },
      }),
      auto,
    );
    expect(seen.blockedBy).toContain("already_requested");
  });

  it("fotoğraf, metin ve link kaynakları aynı kuralı kullanır", () => {
    for (const source of ["photo", "text", "link"] as const) {
      const d = decideExternalDiscovery(input({ source, identity: similarOnly }), auto);
      expect(d).toMatchObject({ trigger: "identity_miss", provider: "shopping" });
    }
  });
});
