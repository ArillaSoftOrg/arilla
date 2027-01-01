/**
 * Odul talebi (docs/decisions/0382). Saglayici YOKTUR: talep yalniz bakiyeyi ayirir, sonucu
 * ileride baglanacak saglayici (testte taklit) bildirir. Hicbir kod ya da cek numarasi saklanmaz.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { adultDeclaredAt } from "./adult.ts";
import { isMpEarning, isRewardEnabled } from "./config.ts";
import { MP_REDEEM_OPTIONS, MP_REDEEM_RULES } from "./mp-rules.ts";
import { availableMp } from "./mp-store.ts";
import { istanbulDay } from "./week.ts";

type Env = Readonly<Record<string, string | undefined>>;
const DAY_MS = 86_400_000;

export type RedemptionRefusal =
  | "unavailable"
  | "option"
  | "age"
  | "account_age"
  | "active_days"
  | "phone"
  | "balance"
  | "recent";

export type RedemptionResult =
  | { status: "reserved" | "existing"; id: number }
  | { status: "refused"; reason: RedemptionRefusal };

export async function requestRedemption(
  db: Database,
  userId: number,
  input: { amount: number; requestKey: string },
  options: { now?: Date; env?: Env } = {},
): Promise<RedemptionResult> {
  const now = options.now ?? new Date();
  const env = options.env ?? process.env;
  const refuse = (reason: RedemptionRefusal): RedemptionResult => ({ status: "refused", reason });
  if (!isRewardEnabled(env) || !isMpEarning(userId, env)) return refuse("unavailable");
  if (!(MP_REDEEM_OPTIONS as readonly number[]).includes(input.amount)) return refuse("option");
  if (!(await adultDeclaredAt(db, userId))) return refuse("age");
  return db.transaction(async (raw) => {
    const tx = raw as unknown as Database;
    // Kazanimla ayni kilit: ayni bakiye iki talepte kullanilamaz.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`mp:${userId}`}, 0))`);
    const existing = await tx.execute<{ id: string }>(sql`
      SELECT id FROM mp_redemption WHERE user_id = ${userId} AND request_key = ${input.requestKey}`);
    if (existing.rows[0]) return { status: "existing", id: Number(existing.rows[0].id) };
    const facts = await tx.execute<{
      created_at: Date | string;
      days: string;
      phone: boolean;
    }>(sql`
      SELECT u.created_at,
             (SELECT count(DISTINCT day) FROM league_event
               WHERE user_id = u.id AND kind = 'research' AND counted
                 AND day <= ${istanbulDay(now)}::date) AS days,
             EXISTS (SELECT 1 FROM user_identity i
                      WHERE i.user_id = u.id AND i.provider = 'phone') AS phone
        FROM app_user u WHERE u.id = ${userId}`);
    const fact = facts.rows[0];
    if (!fact) return refuse("unavailable");
    if (
      now.getTime() - new Date(fact.created_at).getTime() <
      MP_REDEEM_RULES.accountDays * DAY_MS
    ) {
      return refuse("account_age");
    }
    if (Number(fact.days) < MP_REDEEM_RULES.activeDays) return refuse("active_days");
    if (!fact.phone) return refuse("phone");
    const since = new Date(now.getTime() - MP_REDEEM_RULES.everyDays * DAY_MS).toISOString();
    const recent = await tx.execute(sql`
      SELECT 1 FROM mp_redemption WHERE user_id = ${userId} AND status <> 'released'
         AND created_at > ${since}::timestamptz LIMIT 1`);
    if (recent.rows.length > 0) return refuse("recent");
    if ((await availableMp(tx, userId)) < input.amount) return refuse("balance");
    const inserted = await tx.execute<{ id: string }>(sql`
      INSERT INTO mp_redemption (user_id, amount, request_key, created_at, updated_at)
      VALUES (${userId}, ${input.amount}, ${input.requestKey},
              ${now.toISOString()}::timestamptz, ${now.toISOString()}::timestamptz)
      RETURNING id`);
    return { status: "reserved", id: Number(inserted.rows[0]?.id) };
  });
}

/**
 * Saglayici sonucu. `fulfilled`: tek harcama hareketi. `released`: ayrilan cozulur.
 * `unknown`: ayrilmis kalir, ikinci kod uretilmez; mutabakatla sonuclanir.
 */
export async function settleRedemption(
  db: Database,
  input: {
    redemptionId: number;
    outcome: "fulfilled" | "released" | "unknown";
    providerRef?: string;
  },
  now: Date = new Date(),
): Promise<boolean> {
  return db.transaction(async (raw) => {
    const tx = raw as unknown as Database;
    const found = await tx.execute<{ user_id: string; amount: number }>(sql`
      SELECT user_id, amount FROM mp_redemption
       WHERE id = ${input.redemptionId} AND status IN ('reserved', 'unknown') FOR UPDATE`);
    const row = found.rows[0];
    if (!row) return false;
    await tx.execute(sql`
      UPDATE mp_redemption
         SET status = ${input.outcome}, provider_ref = ${input.providerRef ?? null},
             updated_at = ${now.toISOString()}::timestamptz
       WHERE id = ${input.redemptionId}`);
    if (input.outcome === "fulfilled") {
      await tx.execute(sql`
        INSERT INTO mp_ledger (user_id, award_key, category, amount, day, created_at)
        VALUES (${row.user_id}, ${`redeem:${input.redemptionId}`}, 'spend', ${-Number(row.amount)},
                ${istanbulDay(now)}::date, ${now.toISOString()}::timestamptz)
        ON CONFLICT DO NOTHING`);
    }
    return true;
  });
}
