import { classifyClickRequest, consumeLiveExit, defaultLiveSessionStore } from "@arilla/core";
import {
  ANONYMOUS_SESSION_COOKIE,
  anonymousSessionCookieOptions,
  newAnonymousSessionId,
  validAnonymousSessionId,
} from "@arilla/core/anonymous-session";
import { getDatabase } from "@arilla/db";
import { cookies } from "next/headers";
import { requireProductAccess } from "../../../../lib/dal.ts";

/**
 * Sohbetteki internet (katalog dışı) ürünlerin mağazaya KAYITLI çıkışı (karar 0323, CLAUDE.md kural 8).
 *
 * - Adres tarayıcıya hiç verilmez: sohbet yalnız bu yolu (`/git/x/<sohbet>/<jeton>`) gösterir.
 * - Jeton tek kullanımlık ve kullanıcıya bağlıdır; adres burada yeniden doğrulanır.
 * - `external_click` yazılamazsa yönlendirme YAPILMAZ (fail-closed). `offer`/`click` kullanılmaz; sahte `offer_id` yok.
 * - Önyükleme, HEAD ve botlar gerçek tıklama değildir: jeton tüketilmez, kayıt ve yönlendirme yok.
 * - Bayrak (`CHAT_LIVE_OUTBOUND`) kapalıyken yol 404 gibi davranır.
 */
const NO_STORE = { "Cache-Control": "no-store" } as const;
const text = (status: number, body: string) =>
  new Response(body, {
    status,
    headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" },
  });

export async function GET(
  request: Request,
  { params }: { params: Promise<{ conversationId: string; token: string }> },
) {
  const user = await requireProductAccess();
  if (!user) return text(404, "Bulunamadı.");

  if (classifyClickRequest(request) !== "human") {
    return new Response(null, { status: 204, headers: NO_STORE });
  }

  const { conversationId, token } = await params;
  const store = await cookies();
  const existingSessionId = validAnonymousSessionId(store.get(ANONYMOUS_SESSION_COOKIE)?.value);
  const sessionId = existingSessionId ?? newAnonymousSessionId();
  if (!existingSessionId) {
    store.set(ANONYMOUS_SESSION_COOKIE, sessionId, anonymousSessionCookieOptions());
  }

  const result = await consumeLiveExit(
    getDatabase(),
    { conversationId, token, userId: user.id, sessionId },
    { store: defaultLiveSessionStore() },
  );
  switch (result.status) {
    case "ok":
      return new Response(null, {
        status: 302,
        headers: { ...NO_STORE, Location: result.url, "Referrer-Policy": "no-referrer" },
      });
    case "record_failed":
      return text(503, "Şu an mağazaya yönlendirme yapılamıyor. Lütfen tekrar dene.");
    case "expired":
      return text(410, "Bu bağlantının süresi doldu. Sohbetten bağlantıyı yeniden getirebilirsin.");
    default:
      return text(404, "Bulunamadı.");
  }
}
