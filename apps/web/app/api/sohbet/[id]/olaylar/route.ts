import {
  canAccessProduct,
  isChatDiscoveryEnabled,
  isChatProgressEnabled,
  isChatSseEnabled,
  isUuid,
} from "@arilla/core";
import { verifySession } from "../../../../lib/dal.ts";
import { progressStream } from "./progress-stream.ts";
import { turnEventStream } from "./stream.ts";

/**
 * Plan F5 (karar 0247, `CHAT_SSE=on`): konusmanin son turunun olay akisi (`text/event-stream`).
 * Yalniz sahibine. Veritabani baglantisi tutulmaz: kisa indeksli okuma + 400 ms bekleme. `done`
 * olayinda ya da 60 sn sonra kapanir; istemci `Last-Event-ID` ile kaldigi yerden surdurur. Akis
 * acilamazsa istemci mevcut yoklamaya duser (davranis degismez).
 */
export const dynamic = "force-dynamic";
export const maxDuration = 90;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  // Karar 0374: `?ilerleme=1` süren işin anlık durumu; kendi bayrağıyla (`CHAT_PROGRESS`) açılır.
  const progress = new URL(request.url).searchParams.get("ilerleme") === "1";
  if ((!progress && !isChatSseEnabled()) || !isChatDiscoveryEnabled()) {
    return new Response(null, { status: 404 });
  }
  const user = await verifySession();
  if (!user || !canAccessProduct(user)) return new Response(null, { status: 401 });
  const { id } = await context.params;
  if (!isUuid(id)) return new Response(null, { status: 404 });
  if (!progress) return turnEventStream(request, user, id);
  if (!isChatProgressEnabled(user.id)) return new Response(null, { status: 404 });
  return progressStream(request, user, id);
}
