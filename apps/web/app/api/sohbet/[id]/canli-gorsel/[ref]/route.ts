import {
  canAccessProduct,
  defaultLiveSessionStore,
  fetchLiveChatImage,
  isChatDiscoveryEnabled,
  isChatLiveImagesEnabled,
  isSecondHandEnabledFor,
  isUuid,
  loadConversation,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { verifySession } from "../../../../../lib/dal.ts";

/**
 * Canlı (internet) ürün kartının görseli (karar 0326). Tarayıcı Google'a GİTMEZ: görsel sunucuda indirilip aktarılır.
 * - Bayrak `CHAT_LIVE_IMAGES` (üretimde ayrıca hukuk onayı bayrağı) kapalıyken yol 404 gibi davranır.
 * - Adres istekten alınmaz; yalnız ≤ 30 dk oturum kaydındaki gstatic küçük görseli kullanılır (SSRF yok).
 * - Yalnız sohbetin sahibine; hiçbir şey saklanmaz; SerpApi kredisi harcanmaz.
 */
export const dynamic = "force-dynamic";

const HEADERS = {
  "Cache-Control": "private, max-age=600",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "Cross-Origin-Resource-Policy": "same-origin",
} as const;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; ref: string }> },
): Promise<Response> {
  if (!isChatDiscoveryEnabled()) {
    return new Response(null, { status: 404 });
  }
  const user = await verifySession();
  if (!user || !canAccessProduct(user)) return new Response(null, { status: 401 });
  // Alışveriş görselleri bayrağa, ilan görselleri (karar 0342) pilot hesabına bağlıdır.
  if (!isChatLiveImagesEnabled() && !isSecondHandEnabledFor(user.id)) {
    return new Response(null, { status: 404 });
  }
  const { id, ref } = await params;
  if (!isUuid(id)) return new Response(null, { status: 404 });
  // Sahiplik: sohbet bu kullanıcıya ait değilse hiçbir şey okunmaz.
  const view = await loadConversation(getDatabase(), { userId: user.id, conversationId: id });
  if (!view) return new Response(null, { status: 404 });
  const result = await fetchLiveChatImage(
    { userId: user.id, conversationId: id, ref },
    { store: defaultLiveSessionStore() },
  );
  if (result.status !== "ok") {
    return new Response(null, {
      status: result.status === "unavailable" ? 502 : 404,
      headers: { "Cache-Control": "no-store" },
    });
  }
  return new Response(new Uint8Array(result.body), {
    status: 200,
    headers: { ...HEADERS, "Content-Type": result.contentType },
  });
}
