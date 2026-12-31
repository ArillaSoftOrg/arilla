import {
  cronAuthFailureResponse,
  getChatInterpreter,
  recoverPendingTurns,
  withJobRun,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";

/** Yarım kalan sohbet turlarını bitirir (karar 0389); iş mantığı `core/chat/turn` içindedir. */
export const maxDuration = 90;

export async function GET(request: Request): Promise<Response> {
  const denied = cronAuthFailureResponse(
    request.headers.get("authorization"),
    process.env.CRON_SECRET,
  );
  if (denied) return denied;

  let interpreter: ReturnType<typeof getChatInterpreter>;
  try {
    interpreter = getChatInterpreter();
  } catch {
    return Response.json({ skipped: "no_interpreter" });
  }
  const db = getDatabase();
  const result = await withJobRun(db, "chat_turn_recovery", "cron", () =>
    recoverPendingTurns(db, { interpreter }),
  );
  return Response.json(result);
}
