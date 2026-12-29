/**
 * Karar 0344 — yetenek listesi: o görüntüleyen için GERÇEKTEN açık olan işler. Bayraklar ve hesap listelerinden her
 * turda yeniden kurulur; elle tutulan ikinci bir liste yoktur.
 */
import { isFeatureUser } from "../../access/feature-users.ts";
import { isChatImageEnabled, isChatLinkEnabled } from "../config.ts";
import { canSearchLiveProducts } from "../live-chat.ts";
import { canSearchSecondHand } from "../live-secondhand.ts";
import type { Capability } from "./need.ts";

type Env = Readonly<Record<string, string | undefined>>;

export type CapabilityViewer =
  | { kind: "guest" }
  /** `researchAvailable`: bayrak + izin + yapılandırma (servis hesaplar). */
  | { kind: "user"; userId: number; researchAvailable: boolean };

/** Misafirde model ve kişiye açık özellikler yoktur; kayıtlı ve pilot hesap farkı izin listelerinden gelir. */
export function chatCapabilities(viewer: CapabilityViewer, env: Env = process.env): Capability[] {
  if (viewer.kind === "guest") return ["catalog_search"];
  const { userId } = viewer;
  return [
    "catalog_search",
    "general_guidance",
    ...(canSearchLiveProducts(userId, env) ? (["web_product_search"] as const) : []),
    ...(canSearchSecondHand(userId, env) ? (["second_hand_listings"] as const) : []),
    ...(viewer.researchAvailable ? (["web_research"] as const) : []),
    ...(isChatImageEnabled(env) ? (["image_search"] as const) : []),
    ...(isChatLinkEnabled(env) && isFeatureUser("CHAT_LINK_USERS", userId, env)
      ? (["link_search"] as const)
      : []),
  ];
}
