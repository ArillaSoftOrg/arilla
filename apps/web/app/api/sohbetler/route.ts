import {
  CHAT_HISTORY_QUERY_MAX_LENGTH,
  canAccessProduct,
  isChatHistoryCategory,
  listChatHistory,
} from "@arilla/core";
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
  const category = params.get("kategori");
  const pageNumber = Number.parseInt(params.get("sayfa") ?? "1", 10);
  const page = await listChatHistory(getDatabase(), user.id, {
    q,
    category: isChatHistoryCategory(category) ? category : null,
    page: Number.isFinite(pageNumber) ? pageNumber : 1,
  });
  return Response.json(
    {
      page: page.page,
      pageCount: page.pageCount,
      total: page.total,
      categories: page.categories,
      items: page.items.map((item) => ({
        id: item.id,
        title: item.title,
        at: item.lastMessageAt.toISOString(),
        imageUrl: item.imageUrl,
        category: item.category,
      })),
    },
    { headers: NO_STORE },
  );
}
