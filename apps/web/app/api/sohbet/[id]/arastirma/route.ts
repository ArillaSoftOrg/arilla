import {
  canAccessProduct,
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

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  if (!isChatDiscoveryEnabled()) return new Response(null, { status: 404 });
  const user = await verifySession();
  if (!user || !canAccessProduct(user)) return new Response(null, { status: 401 });
  if (!isChatResearchEnabled(user.id)) return new Response(null, { status: 404 });
  const { id } = await context.params;
  const seq = Number(new URL(request.url).searchParams.get("seq"));
  if (!isUuid(id) || !Number.isInteger(seq) || seq < 1) return new Response(null, { status: 404 });
  const db = getDatabase();
  const input = { userId: user.id, conversationId: id };
  const progress = await readResearchProgress(db, { ...input, assistantSeq: seq });
  if (!progress) return new Response(null, { status: 404 });
  if (progress.status === "queued") after(() => executeResearch(db, input));
  return Response.json(progress, { headers: { "cache-control": "private, no-store" } });
}
