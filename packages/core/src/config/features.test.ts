import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FEATURES, resolveFeatures } from "./features.ts";

/** İstemcide ayrı bir görünümü olmayan, yalnız sunucu davranışını açan bayraklar. */
const SERVER_ONLY = `isAdvisorClaimsEnabled isAliExpressImageVariantsEnabled isChatAdvisorEnabled
isChatAnswerEnabled isChatAnswerProductRefsEnabled isChatContextV2Enabled isChatFollowUpsEnabled
isChatGuidanceEnabled isChatImageRerankEnabled isChatLinkInterpretEnabled isChatLiveAdvisorEnabled
isChatLiveEnabled isChatLiveImagesEnabled isChatLiveOutboundEnabled isChatOpeningEnabled
isChatShareEnabled isChatTimingLogEnabled isChatTurnV3Enabled isChatUxV2Enabled isDirectorEnabled
isExternalAutoEnabled isExternalShadowEnabled isLeagueEnabled isLiveShoppingEnabled
isMobileApiEnabled isModelQuestionEnabled isNeedRoutingEnabled isProductDemandEnabled isQuerySenseEnabled
isRealtimeInterpretationEnabled isSafeCompareEnabled isSearchRecoveryEnabled
isSharedTurnWorkEnabled isSourceFlagEnabled isSubtypeIntentEnabled isTrendCoverUploadEnabled
isTrendSchedulePolicyEnabled isTrendTermReadEnabled isTypeFitEnabled isWebSearchEnabled`.split(
  /\s+/,
);
const REGISTERED = `isChatDiscoveryEnabled isChatImageEnabled isChatLinkEnabled isChatSseEnabled
isChatProgressEnabled isChatResearchEnabled isChatResearchTimelineEnabled`.split(/\s+/);

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return path.endsWith(".ts") && !path.endsWith(".test.ts") ? [path] : [];
  });

describe("feature registry (decision 0390)", () => {
  it("forces every new flag to be registered or marked server only", () => {
    const flags = sources(join(import.meta.dirname, "..")).flatMap((file) =>
      [
        ...readFileSync(file, "utf8").matchAll(
          /export (?:async )?function (is\w+(?:Enabled|On))\b/g,
        ),
      ].map((match) => match[1] as string),
    );
    const known = new Set([...SERVER_ONLY, ...REGISTERED]);
    expect(flags.filter((flag) => !known.has(flag))).toEqual([]);
    expect(Object.keys(FEATURES)).toHaveLength(REGISTERED.length);
  });

  it("resolves the same features for web and mobile, narrowed only by the platform switch", () => {
    const env = { CHAT_DISCOVERY_ENABLED: "true", CHAT_IMAGE_ENABLED: "true" };
    const web = resolveFeatures({ userId: 1, platform: "web" }, env);
    expect(resolveFeatures({ userId: 1, platform: "ios" }, env)).toEqual(web);
    const off = { ...env, FEATURE_PLATFORM_OFF: "image:ios, sse:android" };
    expect(resolveFeatures({ userId: 1, platform: "ios" }, off).image).toBe(false);
    expect(resolveFeatures({ userId: 1, platform: "android" }, off).image).toBe(web.image);
    // Kapalı özelliği hiçbir platform bildirimi açamaz.
    expect(resolveFeatures({ userId: 1, platform: "unknown" }, {}).image).toBe(false);
  });
});
