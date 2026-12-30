/**
 * ManiPuan hak hesabi (docs/decisions/0375). Haklar sunucu kayitlarindan TURETILIR (lig
 * hareketleri, karsilastirma, favori, alarm, yanit oyu, anket, hesap) ve defterde yoksa eklenir;
 * tekrar calismasi, cift sekme ve kacan kanca ayni sonucu verir. Tum yazimlar kullanici basina
 * danisma kilidi altindadir; tekil hak ayrica `award_key` kisitiyla korunur.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { isMpEarning, mpStartedAt } from "./config.ts";
import {
  ACHIEVEMENTS,
  type AchievementMetric,
  computeStreak,
  MP_CAPS,
  MP_CONTRIBUTION,
  MP_DAILY,
  ONE_TIME_TASKS,
  type OneTimeKey,
} from "./mp-rules.ts";
import { addDays, istanbulDay, weekStartOf } from "./week.ts";

type Env = Readonly<Record<string, string | undefined>>;

const SYNC_EVERY_MS = 5 * 60_000;

export type MpCategory = "one_time" | "daily" | "streak" | "contribution" | "achievement";

interface Candidate {
  key: string;
  category: MpCategory;
  amount: number;
  day: string;
}

export interface MpMemberRow {
  joinedAt: Date;
  syncedAt: Date | null;
  seenLedger: number;
}

export async function readMpMember(db: Database, userId: number): Promise<MpMemberRow | null> {
  const result = await db.execute<{
    joined_at: Date | string;
    synced_at: Date | string | null;
    seen_ledger: string;
  }>(sql`SELECT joined_at, synced_at, seen_ledger FROM mp_member WHERE user_id = ${userId}`);
  const row = result.rows[0];
  return row
    ? {
        joinedAt: new Date(row.joined_at),
        syncedAt: row.synced_at ? new Date(row.synced_at) : null,
        seenLedger: Number(row.seen_ledger),
      }
    : null;
}

export interface MpFacts {
  researches: { day: string; slot: string | null; flavor: string | null; productId: number }[];
  compares: { day: string; pair: string }[];
  saved: string | null;
  alerted: string | null;
  categories: number;
}

export async function loadMpFacts(db: Database, userId: number, since: Date): Promise<MpFacts> {
  const from = since.toISOString();
  const researches = await db.execute<{
    day: string;
    slot: string | null;
    flavor: string | null;
    product_id: string;
  }>(sql`
    SELECT day::text AS day, slot, flavor, product_ids[1] AS product_id FROM league_event
     WHERE user_id = ${userId} AND kind = 'research' AND counted
       AND occurred_at >= ${from}::timestamptz
     ORDER BY occurred_at, id`);
  const compares = await db.execute<{ day: string; pair: string }>(sql`
    SELECT day::text AS day, array_to_string(product_ids, ':') AS pair FROM league_comparison
     WHERE user_id = ${userId} AND created_at >= ${from}::timestamptz ORDER BY created_at, id`);
  const first = await db.execute<{
    saved: Date | string | null;
    alerted: Date | string | null;
  }>(sql`
    SELECT (SELECT min(created_at) FROM saved_item
             WHERE user_id = ${userId} AND created_at >= ${from}::timestamptz) AS saved,
           (SELECT min(created_at) FROM alert
             WHERE user_id = ${userId} AND kind = 'price_drop'
               AND created_at >= ${from}::timestamptz) AS alerted`);
  // Arastirmanin ilk urununun kategorisi: tek sonuc listesi on kategori saydirmasin.
  const categories = await db.execute<{ n: string }>(sql`
    SELECT count(DISTINCT p.category_id) AS n FROM league_event e
      JOIN product p ON p.id = e.product_ids[1]
     WHERE e.user_id = ${userId} AND e.kind = 'research' AND e.counted
       AND e.occurred_at >= ${from}::timestamptz`);
  const day = (value: Date | string | null | undefined) =>
    value ? istanbulDay(new Date(value)) : null;
  return {
    researches: researches.rows.map((row) => ({
      day: row.day,
      slot: row.slot,
      flavor: row.flavor,
      productId: Number(row.product_id),
    })),
    compares: compares.rows,
    saved: day(first.rows[0]?.saved),
    alerted: day(first.rows[0]?.alerted),
    categories: Number(categories.rows[0]?.n ?? 0),
  };
}

export function mpProgress(facts: MpFacts): Record<AchievementMetric, number> {
  return {
    researches: facts.researches.length,
    days: new Set(facts.researches.map((row) => row.day)).size,
    categories: facts.categories,
    images: facts.researches.filter((row) => row.flavor === "image").length,
    pairs: new Set(facts.compares.map((row) => row.pair)).size,
  };
}

async function candidates(
  tx: Database,
  userId: number,
  member: MpMemberRow,
  facts: MpFacts,
  now: Date,
  env: Env,
): Promise<Candidate[]> {
  const today = istanbulDay(now);
  const out: Candidate[] = [];
  const once = (key: OneTimeKey, day: string | null | undefined) => {
    const task = ONE_TIME_TASKS.find((item) => item.key === key);
    if (task && day) out.push({ key: `once:${key}`, category: "one_time", amount: task.mp, day });
  };

  // Hesap ve e-posta: yalniz program baslangicindan SONRA olan olaylar (gecmise dagitim yok).
  const account = await tx.execute<{
    created_at: Date | string;
    email_verified_at: Date | string | null;
  }>(sql`SELECT created_at, email_verified_at FROM app_user WHERE id = ${userId}`);
  const start = mpStartedAt(env) ?? member.joinedAt;
  const after = (value: Date | string | null | undefined) =>
    value && new Date(value) >= start ? istanbulDay(new Date(value)) : null;
  once("account", after(account.rows[0]?.created_at));
  once("email", after(account.rows[0]?.email_verified_at));
  once("chat", facts.researches[0]?.day);
  once("image", facts.researches.find((row) => row.flavor === "image")?.day);
  once("link", facts.researches.find((row) => row.flavor === "link")?.day);
  once("compare", facts.compares[0]?.day);
  once("alert", facts.alerted);
  once("save", facts.saved);

  for (const row of facts.researches) {
    if (row.slot !== "research_1" && row.slot !== "research_2") continue;
    out.push({
      key: `daily:${row.day}:${row.slot}`,
      category: "daily",
      amount: MP_DAILY[row.slot],
      day: row.day,
    });
  }
  for (const row of facts.compares) {
    out.push({
      key: `daily:${row.day}:compare`,
      category: "daily",
      amount: MP_DAILY.compare,
      day: row.day,
    });
  }

  const days = [...new Set(facts.researches.map((row) => row.day))].sort();
  for (const hit of computeStreak(days, today).hits) {
    out.push({ key: `streak:${hit.day}`, category: "streak", amount: hit.mp, day: hit.day });
  }

  const from = member.joinedAt.toISOString();
  const ratings = await tx.execute<{ message_id: string; created_at: Date | string }>(sql`
    SELECT f.message_id, f.created_at FROM chat_result_feedback f
      JOIN conversation c ON c.id = f.conversation_id
     WHERE c.user_id = ${userId} AND f.created_at >= ${from}::timestamptz
     ORDER BY f.created_at, f.message_id`);
  for (const row of ratings.rows) {
    out.push({
      key: `rating:${row.message_id}`,
      category: "contribution",
      amount: MP_CONTRIBUTION.rating,
      day: istanbulDay(new Date(row.created_at)),
    });
  }
  const surveys = await tx.execute<{ form_id: string; submitted_at: Date | string }>(sql`
    SELECT form_id, min(submitted_at) AS submitted_at FROM form_response
     WHERE user_id = ${userId} AND submitted_at >= ${from}::timestamptz
     GROUP BY form_id ORDER BY 2, 1`);
  for (const row of surveys.rows) {
    out.push({
      key: `survey:${row.form_id}`,
      category: "contribution",
      amount: MP_CONTRIBUTION.survey,
      day: istanbulDay(new Date(row.submitted_at)),
    });
  }
  return out;
}

interface LedgerRow {
  key: string;
  category: string;
  amount: number;
  day: string;
}

/** Kalan kotayi asan kisim verilmez ve devretmez; 0 ise hic yazilmaz. */
export function grantable(candidate: Candidate, ledger: readonly LedgerRow[]): number {
  const sum = (rows: readonly LedgerRow[]) => rows.reduce((total, row) => total + row.amount, 0);
  const same = ledger.filter((row) => row.category === candidate.category);
  const month = candidate.day.slice(0, 7);
  const inMonth = same.filter((row) => row.day.startsWith(month));
  let left = candidate.amount;
  if (candidate.category === "daily") {
    left = Math.min(
      left,
      MP_CAPS.dailyPerDay - sum(same.filter((row) => row.day === candidate.day)),
      MP_CAPS.dailyPerMonth - sum(inMonth),
    );
  } else if (candidate.category === "streak") {
    const floor = addDays(candidate.day, -29);
    left = Math.min(
      left,
      MP_CAPS.streakPer30Days -
        sum(same.filter((row) => row.day >= floor && row.day <= candidate.day)),
    );
  } else if (candidate.category === "contribution") {
    const week = weekStartOf(candidate.day);
    if (
      candidate.key.startsWith("rating:") &&
      same.filter((row) => row.key.startsWith("rating:") && weekStartOf(row.day) === week).length >=
        MP_CAPS.ratingsPerWeek
    ) {
      return 0;
    }
    left = Math.min(left, MP_CAPS.contributionPerMonth - sum(inMonth));
  }
  return Math.max(0, left);
}

/**
 * Eksik haklari deftere ekler. `force` degilse en cok 5 dakikada bir calisir. `since`: ilk
 * katilimda tetikleyen hareketin ani (o hareket sayilsin, oncesi sayilmasin).
 */
export async function syncMp(
  db: Database,
  userId: number,
  options: { now?: Date; env?: Env; force?: boolean; since?: Date } = {},
): Promise<void> {
  const now = options.now ?? new Date();
  const env = options.env ?? process.env;
  if (!isMpEarning(userId, env)) return;
  const current = await readMpMember(db, userId);
  if (
    !options.force &&
    current?.syncedAt &&
    now.getTime() - current.syncedAt.getTime() < SYNC_EVERY_MS
  ) {
    return;
  }
  await db.transaction(async (raw) => {
    const tx = raw as unknown as Database;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`mp:${userId}`}, 0))`);
    await tx.execute(sql`
      INSERT INTO mp_member (user_id, joined_at)
      VALUES (${userId},
              ${new Date((options.since ?? now).getTime() - 60_000).toISOString()}::timestamptz)
      ON CONFLICT DO NOTHING`);
    const member = await readMpMember(tx, userId);
    if (!member) return;
    const facts = await loadMpFacts(tx, userId, member.joinedAt);
    const stored = await tx.execute<{
      award_key: string;
      category: string;
      amount: number;
      day: string;
    }>(sql`
      SELECT award_key, category, amount, day::text AS day FROM mp_ledger WHERE user_id = ${userId}`);
    const ledger: LedgerRow[] = stored.rows.map((row) => ({
      key: row.award_key,
      category: row.category,
      amount: Number(row.amount),
      day: row.day,
    }));
    const paid = new Set(ledger.map((row) => row.key));
    const pay = async (candidate: Candidate) => {
      if (paid.has(candidate.key)) return;
      const amount = grantable(candidate, ledger);
      if (amount === 0) return;
      await tx.execute(sql`
        INSERT INTO mp_ledger (user_id, award_key, category, amount, day, created_at)
        VALUES (${userId}, ${candidate.key}, ${candidate.category}, ${amount},
                ${candidate.day}::date, ${now.toISOString()}::timestamptz)
        ON CONFLICT DO NOTHING`);
      paid.add(candidate.key);
      ledger.push({ ...candidate, amount });
    };
    for (const candidate of await candidates(tx, userId, member, facts, now, env)) {
      await pay(candidate);
    }
    const progress = mpProgress(facts);
    for (const achievement of ACHIEVEMENTS) {
      if (progress[achievement.metric] < achievement.threshold) continue;
      const unlocked = await tx.execute(sql`
        INSERT INTO mp_achievement (user_id, key, unlocked_at)
        VALUES (${userId}, ${achievement.key}, ${now.toISOString()}::timestamptz)
        ON CONFLICT DO NOTHING RETURNING key`);
      if (unlocked.rows.length > 0) {
        await pay({
          key: `ach:${achievement.key}`,
          category: "achievement",
          amount: achievement.mp,
          day: istanbulDay(now),
        });
      }
    }
    await tx.execute(sql`
      UPDATE mp_member SET synced_at = ${now.toISOString()}::timestamptz WHERE user_id = ${userId}`);
  });
}
