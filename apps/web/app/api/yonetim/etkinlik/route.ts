/**
 * Yönetim konsolunda GERÇEK kullanıcı etkileşimi (karar 0361). Yönetim hareketsizlik saatini yalnız
 * bu uç ilerletir; sayfa çizimi, server action, yoklama ve diğer API'ler ilerletmez. İstemci yalnız
 * tarayıcının güvenilir (`isTrusted`) tıklama/tuş/girdi olaylarında çağırır. Süresi dolmuş yönetim
 * oturumu canlandırılmaz.
 */
import {
  adminHostPolicy,
  hasCapability,
  isAdminRequestHost,
  touchAdminActivity,
  verifySessionToken,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { isSameOriginPost } from "../../../lib/same-origin.ts";
import { readSessionCookie } from "../../../lib/session-cookie.ts";

export const dynamic = "force-dynamic";

function reply(status: number): Response {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request): Promise<Response> {
  if (!isAdminRequestHost(adminHostPolicy(), request.headers.get("host"))) return reply(404);
  if (!isSameOriginPost(request)) return reply(404);
  const token = await readSessionCookie();
  const db = getDatabase();
  const user = token ? await verifySessionToken(db, token) : null;
  if (!(user?.sessionId && hasCapability(user.role, "admin.access"))) return reply(404);
  return reply((await touchAdminActivity(db, user.sessionId)) ? 204 : 401);
}
