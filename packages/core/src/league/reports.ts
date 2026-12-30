/** Sorun bildirimi ve onay gerektiren katkilar (docs/decisions/0382). */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { recordAdminEvent } from "../admin/audit.ts";
import { type AdminActor, assertCapability } from "../admin/capabilities.ts";
import { isMpEarning, isReportEnabled } from "./config.ts";
import { syncMp } from "./mp-store.ts";

type Env = Readonly<Record<string, string | undefined>>;

export const MP_REPORT_KINDS = ["match", "price", "link"] as const;
export type MpReportKind = (typeof MP_REPORT_KINDS)[number];
export const MP_FEEDBACK_KINDS = ["detailed", "feature", "bug"] as const;
export type MpFeedbackKind = (typeof MP_FEEDBACK_KINDS)[number];

/** Bekleyen bildirim sayisi siniri: onay kuyrugu tek hesapla doldurulamaz. */
const PENDING_LIMIT = 10;

export const canReport = (userId: number, env: Env = process.env): boolean =>
  isReportEnabled(env) && isMpEarning(userId, env);

export type ReportResult = "received" | "duplicate" | "limit" | "unavailable";

export async function createMpReport(
  db: Database,
  userId: number,
  input: { kind: unknown; productId: unknown },
  env: Env = process.env,
): Promise<ReportResult> {
  const kind = MP_REPORT_KINDS.find((item) => item === input.kind);
  const productId = Number(input.productId);
  if (!canReport(userId, env) || !kind || !Number.isSafeInteger(productId)) return "unavailable";
  const pending = await db.execute<{ n: string }>(sql`
    SELECT count(*) AS n FROM mp_report WHERE user_id = ${userId} AND status = 'pending'`);
  if (Number(pending.rows[0]?.n ?? 0) >= PENDING_LIMIT) return "limit";
  const inserted = await db.execute(sql`
    INSERT INTO mp_report (user_id, kind, product_id)
    SELECT ${userId}, ${kind}, id FROM product WHERE id = ${productId}
    ON CONFLICT DO NOTHING RETURNING id`);
  return inserted.rows.length > 0 ? "received" : "duplicate";
}

/** Onaylanan ayni sorun (tur + urun) baska bildirimden puan uretmez. */
export async function decideMpReport(
  db: Database,
  actor: AdminActor,
  input: { reportId: number; approve: boolean },
  env: Env = process.env,
): Promise<"approved" | "duplicate" | "rejected" | "not_found"> {
  assertCapability(actor, "league.manage");
  const outcome = await db.transaction(async (raw) => {
    const tx = raw as unknown as Database;
    const found = await tx.execute<{ user_id: string; kind: string; product_id: string }>(sql`
      SELECT user_id, kind, product_id FROM mp_report
       WHERE id = ${input.reportId} AND status = 'pending' FOR UPDATE`);
    const report = found.rows[0];
    if (!report) return null;
    let status: "approved" | "duplicate" | "rejected" = "rejected";
    if (input.approve) {
      await tx.execute(sql`
        SELECT pg_advisory_xact_lock(hashtextextended(${`mp-issue:${report.kind}:${report.product_id}`}, 0))`);
      const same = await tx.execute(sql`
        SELECT 1 FROM mp_report WHERE kind = ${report.kind} AND product_id = ${report.product_id}
           AND status = 'approved' LIMIT 1`);
      status = same.rows.length > 0 ? "duplicate" : "approved";
    }
    await tx.execute(sql`
      UPDATE mp_report SET status = ${status}, decided_at = now(), decided_by = ${actor.userId}
       WHERE id = ${input.reportId}`);
    await recordAdminEvent(raw, {
      actor,
      action: "league.report_decision",
      targetType: "mp_report",
      targetId: input.reportId,
      before: { status: "pending" },
      after: { status },
    });
    return { status, userId: Number(report.user_id) };
  });
  if (!outcome) return "not_found";
  await syncMp(db, outcome.userId, { env, force: true });
  return outcome.status;
}

export async function awardMpFeedback(
  db: Database,
  actor: AdminActor,
  input: { feedbackId: number; kind: unknown },
  env: Env = process.env,
): Promise<"awarded" | "already" | "not_found"> {
  assertCapability(actor, "league.manage");
  const kind = MP_FEEDBACK_KINDS.find((item) => item === input.kind);
  if (!kind) return "not_found";
  const outcome = await db.transaction(async (raw) => {
    const tx = raw as unknown as Database;
    const found = await tx.execute<{ user_id: string }>(sql`
      SELECT user_id FROM feedback WHERE id = ${input.feedbackId} AND user_id IS NOT NULL`);
    const userId = found.rows[0]?.user_id;
    if (!userId) return "not_found" as const;
    const inserted = await tx.execute(sql`
      INSERT INTO mp_feedback_award (feedback_id, kind, decided_by)
      VALUES (${input.feedbackId}, ${kind}, ${actor.userId})
      ON CONFLICT DO NOTHING RETURNING feedback_id`);
    if (inserted.rows.length === 0) return "already" as const;
    await recordAdminEvent(raw, {
      actor,
      action: "league.feedback_award",
      targetType: "feedback",
      targetId: input.feedbackId,
      after: { kind },
    });
    return { userId: Number(userId) };
  });
  if (typeof outcome === "string") return outcome;
  await syncMp(db, outcome.userId, { env, force: true });
  return "awarded";
}

/** `review`: yeni adim odenmez. `cancelled`: odenenler de karsi kayitla geri alinir. */
export async function blockMpInvite(
  db: Database,
  actor: AdminActor,
  input: { referralId: number; status: "review" | "cancelled"; reason: string },
  env: Env = process.env,
): Promise<"blocked" | "not_found" | "invalid"> {
  assertCapability(actor, "league.manage");
  const reason = input.reason.trim();
  if (reason.length < 3 || reason.length > 300) return "invalid";
  if (input.status !== "review" && input.status !== "cancelled") return "invalid";
  const users = await db.transaction(async (raw) => {
    const tx = raw as unknown as Database;
    const found = await tx.execute<{
      inviter_user_id: string | null;
      invitee_user_id: string;
    }>(sql`SELECT inviter_user_id, invitee_user_id FROM referral WHERE id = ${input.referralId}`);
    const row = found.rows[0];
    if (!row) return null;
    await tx.execute(sql`
      INSERT INTO mp_invite_block (referral_id, status, reason, decided_by)
      VALUES (${input.referralId}, ${input.status}, ${reason}, ${actor.userId})
      ON CONFLICT (referral_id) DO UPDATE
         SET status = EXCLUDED.status, reason = EXCLUDED.reason, decided_at = now(),
             decided_by = EXCLUDED.decided_by`);
    await recordAdminEvent(raw, {
      actor,
      action: "league.invite_block",
      targetType: "referral",
      targetId: input.referralId,
      after: { status: input.status },
      reason,
    });
    return [row.inviter_user_id, row.invitee_user_id].filter((id) => id !== null).map(Number);
  });
  if (!users) return "not_found";
  for (const userId of users) await syncMp(db, userId, { env, force: true });
  return "blocked";
}
