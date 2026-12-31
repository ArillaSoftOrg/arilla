/**
 * Web ve mobilin ortak tur işi (karar 0389). İki platform ve kurtarma işi AYNI işlevleri çağırır;
 * tekillik mevcut tur kirası, `model_calls` sayacı ve araştırma kirasıyla sağlanır.
 * `TURN_WORK=legacy`: mobilde yeni davranışlar ve kurtarma kapanır (geri alma).
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { isChatDiscoveryEnabled } from "../config.ts";
import type { ChatInterpreter } from "../interpreter.ts";
import { executeResearch } from "../research.ts";
import { type ProcessTurnInput, type ProcessTurnResult, processPendingTurn } from "../service.ts";

type Env = Readonly<Record<string, string | undefined>>;

export function isSharedTurnWorkEnabled(env: Env = process.env): boolean {
  return env.TURN_WORK?.trim().toLowerCase() !== "legacy";
}

/** Tur cevaplanır; cevap araştırma istediyse aynı işte yürütülür (istemcinin yoklaması beklenmez). */
export async function processTurnAndResearch(
  db: Database,
  input: ProcessTurnInput,
): Promise<ProcessTurnResult> {
  const result = await processPendingTurn(db, input);
  if (result.status === "answered") {
    await executeResearch(db, { userId: input.userId, conversationId: input.conversationId });
  }
  return result;
}

/** Sahipsiz sayılmadan önce isteğin kendi `after()` işine tanınan süre. */
const RECOVER_AFTER_SECONDS = 90;
/** Bundan eski mesaj kurtarılmaz: kullanıcı beklemeyi bırakmıştır. */
const RECOVER_WINDOW_MINUTES = 30;
const RECOVER_BATCH = 5;

export interface RecoveryResult {
  turns: number;
  /** Modelsiz yedekle kapatılan (çağrı sonucu belirsiz) tur sayısı. */
  withoutModel: number;
  research: number;
}

export interface RecoveryDeps {
  interpreter: ChatInterpreter;
  env?: Env;
  research?: typeof executeResearch;
}

/**
 * Yeniden başlatma ya da dağıtımda yarım kalan turları ve sırada kalan araştırmaları bitirir.
 * Model çağrısı BAŞLAMIŞ ama sonucu kaydedilmemişse (`model_calls > 0`, checkpoint yok) Gemini
 * yeniden çağrılmaz: tur modelsiz yedek cevapla kapanır.
 */
export async function recoverPendingTurns(
  db: Database,
  deps: RecoveryDeps,
): Promise<RecoveryResult> {
  const env = deps.env ?? process.env;
  const result: RecoveryResult = { turns: 0, withoutModel: 0, research: 0 };
  if (!isSharedTurnWorkEnabled(env) || !isChatDiscoveryEnabled(env)) return result;

  const pending = await db.execute<{ id: string; user_id: number; ambiguous: boolean }>(sql`
    SELECT c.id::text AS id, c.user_id::int AS user_id,
           COALESCE(t.model_calls > 0 AND t.intent IS NULL, false) AS ambiguous
      FROM conversation c
      JOIN chat_message m ON m.conversation_id = c.id AND m.seq = c.message_count
      LEFT JOIN chat_turn t ON t.conversation_id = c.id AND t.user_message_seq = m.seq
     WHERE m.role = 'user'
       AND m.created_at < now() - make_interval(secs => ${RECOVER_AFTER_SECONDS})
       AND m.created_at > now() - make_interval(mins => ${RECOVER_WINDOW_MINUTES})
       AND (c.processing_until IS NULL OR c.processing_until < now())
     ORDER BY m.created_at
     LIMIT ${RECOVER_BATCH}
  `);
  for (const row of pending.rows) {
    const done = await processPendingTurn(db, {
      userId: row.user_id,
      conversationId: row.id,
      interpreter: deps.interpreter,
      // Sayaç "izin yok" der: model çağrılmaz, mevcut deterministik yedek yazılır.
      ...(row.ambiguous
        ? { turnQuota: async () => ({ allowed: false, retryAfterSeconds: 0 }) as never }
        : {}),
    });
    if (done.status !== "answered") continue;
    result.turns += 1;
    if (row.ambiguous) result.withoutModel += 1;
  }

  const queued = await db.execute<{ id: string; user_id: number }>(sql`
    SELECT DISTINCT conversation_id::text AS id, user_id::int AS user_id FROM research_run
     WHERE status = 'queued' AND created_at < now() - make_interval(secs => ${RECOVER_AFTER_SECONDS})
     LIMIT ${RECOVER_BATCH}
  `);
  for (const row of queued.rows) {
    const status = await (deps.research ?? executeResearch)(db, {
      userId: row.user_id,
      conversationId: row.id,
    });
    if (status !== null) result.research += 1;
  }
  return result;
}
