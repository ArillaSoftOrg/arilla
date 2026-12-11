import {
  canAccessProduct,
  cancelResearch,
  executeResearch,
  isChatDiscoveryEnabled,
  isChatResearchEnabled,
  isUuid,
  readResearchProgress,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { after } from "next/server";
import { verifySession } from "../../../../lib/dal.ts";

/**
 * Sohbet içi araştırmanın ilerlemesi (karar 0273). Yalnız sahibine. Koşu kuyruktaysa yanıttan
 * sonra yürütülür (`executeResearch` atomik alır; tekrar çağrı güvenlidir).
 */
export const dynamic = "force-dynamic";
export const maxDuration = 90;

/** Oturum, ürün erişimi, bayrak ve parametreler; uygun değilse hazır yanıt. */
async function authorize(request: Request, params: Promise<{ id: string }>) {
  if (!isChatDiscoveryEnabled()) return new Response(null, { status: 404 });
  const user = await verifySession();
  if (!user || !canAccessProduct(user)) return new Response(null, { status: 401 });
  if (!isChatResearchEnabled(user.id)) return new Response(null, { status: 404 });
  const { id } = await params;
  const seq = Number(new URL(request.url).searchParams.get("seq"));
  if (!isUuid(id) || !Number.isInteger(seq) || seq < 1) return new Response(null, { status: 404 });
  return { userId: user.id, conversationId: id, assistantSeq: seq };
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const input = await authorize(request, context.params);
  if (input instanceof Response) return input;
  const db = getDatabase();
  const progress = await readResearchProgress(db, input);
  if (!progress) return new Response(null, { status: 404 });
  if (progress.status === "queued") after(() => executeResearch(db, input));
  return Response.json(progress, { headers: { "cache-control": "private, no-store" } });
}

/** Araştırmayı durdur. Çerez `SameSite=Lax`; ayrıca yalnız aynı kökenden kabul edilir. */
export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return new Response(null, { status: 403 });
  }
  const input = await authorize(request, context.params);
  if (input instanceof Response) return input;
  await cancelResearch(getDatabase(), input);
  return new Response(null, { status: 204 });
}
