/**
 * İstemcide görünen özelliklerin tek kaydı (karar 0389): web sayfası ve mobil `config` ucu aynı
 * çözümlemeyi okur. Ortam değişkeni adları ve anlamları değişmez.
 *
 * `FEATURE_PLATFORM_OFF=image:ios,sse:android`: bir platformda arayüzü acil kapatır (boşsa etkisiz).
 * Yalnız DARALTIR: istemcinin bildirdiği platform hiçbir özellik açmaz, yetki vermez.
 */
import { isChatDiscoveryEnabled, isChatImageEnabled, isChatLinkEnabled } from "../chat/config.ts";
import { isChatProgressEnabled } from "../chat/progress.ts";
import { isChatResearchEnabled } from "../chat/research.ts";
import { isChatResearchTimelineEnabled } from "../chat/research-timeline.ts";
import { isChatSseEnabled } from "../chat/turn-store.ts";

type Env = Readonly<Record<string, string | undefined>>;

export type FeaturePlatform = "web" | "android" | "ios" | "unknown";

export const FEATURES = {
  chat: (_userId: number | null, env: Env) => isChatDiscoveryEnabled(env),
  image: (_userId: number | null, env: Env) => isChatImageEnabled(env),
  link: (_userId: number | null, env: Env) => isChatLinkEnabled(env),
  sse: (_userId: number | null, env: Env) => isChatSseEnabled(env),
  progress: (userId: number | null, env: Env) =>
    userId !== null && isChatProgressEnabled(userId, env),
  research: (userId: number | null, env: Env) =>
    userId !== null && isChatResearchEnabled(userId, env),
  researchTimeline: (_userId: number | null, env: Env) => isChatResearchTimelineEnabled(env),
} as const;

export type FeatureKey = keyof typeof FEATURES;

function platformOff(feature: FeatureKey, platform: FeaturePlatform, env: Env): boolean {
  return (env.FEATURE_PLATFORM_OFF ?? "")
    .split(",")
    .some((entry) => entry.trim() === `${feature}:${platform}`);
}

export function resolveFeatures(
  viewer: { userId: number | null; platform: FeaturePlatform },
  env: Env = process.env,
): Record<FeatureKey, boolean> {
  return Object.fromEntries(
    (Object.keys(FEATURES) as FeatureKey[]).map((key) => [
      key,
      FEATURES[key](viewer.userId, env) && !platformOff(key, viewer.platform, env),
    ]),
  ) as Record<FeatureKey, boolean>;
}
