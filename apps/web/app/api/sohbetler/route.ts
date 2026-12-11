import { CHAT_HISTORY_QUERY_MAX_LENGTH, canAccessProduct, listChatHistory } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { verifySession } from "../../lib/dal.ts";

const NO_STORE = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
} as const;

/**
 * Sohbet geçmişi (karar 0284): oturumdaki kullanıcının kendi sohbetleri. `user_id` YALNIZCA
 * oturumdan gelir. Kütüphane menüsü açılınca çağrılır; model çağrısı ve yazma yoktur.
 */
export async function GET(request: Request): Promise<Response> {
  const user = await verifySession();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  if (!canAccessProduct(user)) {
    return Response.json({ error: "forbidden" }, { status: 403, headers: NO_STORE });
  }
  const params = new URL(request.url).searchParams;
  const q = (params.get("q") ?? "").slice(0, CHAT_HISTORY_QUERY_MAX_LENGTH);
  const cursor = params.get("cursor");
  const page = await listChatHistory(getDatabase(), user.id, {
    q,
    cursor: cursor && cursor.length <= 80 ? cursor : null,
  });
  return Response.json(
    {
      nextCursor: page.nextCursor,
      items: page.items.map((item) => ({
        id: item.id,
        title: item.title,
        at: item.lastMessageAt.toISOString(),
      })),
    },
    { headers: NO_STORE },
  );
}
