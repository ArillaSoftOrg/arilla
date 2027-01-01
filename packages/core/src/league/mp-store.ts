/**
 * ManiPuan hak hesabi (docs/decisions/0375). Haklar sunucu kayitlarindan TURETILIR (lig
 * hareketleri, karsilastirma, favori, alarm, yanit oyu, anket, hesap) ve defterde yoksa eklenir;
 * tekrar calismasi, cift sekme ve kacan kanca ayni sonucu verir. Tum yazimlar kullanici basina
 * danisma kilidi altindadir; tekil hak ayrica `award_key` kisitiyla korunur.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { adultDeclaredAt } from "./adult.ts";
import {
  isInviteMpEnabled,
  isMpEarning,
  isPurchaseMpEnabled,
  isReportEnabled,
  mpStartedAt,
} from "./config.ts";
import {
  ACHIEVEMENTS,
  type AchievementMetric,
  computeStreak,
  MP_CAPS,
  MP_CONTRIBUTION,
  MP_DAILY,
  MP_FEEDBACK_PER_MONTH,
  MP_INVITE,
  MP_REPORTS_PER_WEEK,
  ONE_TIME_TASKS,
  type OneTimeKey,
  purchaseMp,
} from "./mp-rules.ts";
import { addDays, istanbulDay, weekStartOf } from "./week.ts";

type Env = Readonly<Record<string, string | undefined>>;

const SYNC_EVERY_MS = 5 * 60_000;

export type MpCategory =
  | "one_time"
  | "daily"
  | "streak"
  | "contribution"
  | "achievement"
  | "invite"
  | "purchase";

/** Anket odulu disinda tutulan form: tamamlanmasi "alisveris tercihleri" gorevidir. */
const PREFERENCES_FORM = "seni-taniyalim";

/** Kullanicinin kazanabildigi anlar: katilimdan sonra ve kapali aralik disinda. */
export type Open = (at: Date) => boolean;

export async function readOpen(db: Database, userId: number, since: Date): Promise<Open> {
  const pauses = await db.execute<{ paused_from: Date | string; paused_to: Date | string | null }>(
    sql`SELECT paused_from, paused_to FROM mp_pause WHERE user_id = ${userId}`,
  );
  const ranges = pauses.rows.map((row) => ({
    from: new Date(row.paused_from).getTime(),
    to: row.paused_to ? new Date(row.paused_to).getTime() : Number.POSITIVE_INFINITY,
  }));
  return (at) => {
    const time = at.getTime();
    return (
      time >= since.getTime() && !ranges.some((range) => time >= range.from && time < range.to)
    );
  };
}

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

/** Haklarin sayildigi baslangic: katilim ile 18+ beyaninin sonuncusu. */
export const countsFrom = (joinedAt: Date, declaredAt: Date): Date =>
  declaredAt > joinedAt ? declaredAt : joinedAt;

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
  /** Kapali araliklar dahil arastirma gunleri: seri yonetici kapatmasiyla bozulmaz. */
  streakDays: string[];
  compares: { day: string; pair: string }[];
  saved: string | null;
  alerted: string | null;
  categories: number;
  bugs: number;
}

export async function loadMpFacts(
  db: Database,
  userId: number,
  since: Date,
  open: Open,
): Promise<MpFacts> {
  const from = since.toISOString();
  const researches = await db.execute<{
    day: string;
    slot: string | null;
    flavor: string | null;
    product_id: string;
    category_id: string | null;
    occurred_at: Date | string;
  }>(sql`
    SELECT e.day::text AS day, e.slot, e.flavor, e.product_ids[1] AS product_id, p.category_id,
           e.occurred_at
      FROM league_event e LEFT JOIN product p ON p.id = e.product_ids[1]
     WHERE e.user_id = ${userId} AND e.kind = 'research' AND e.counted
       AND e.occurred_at >= ${from}::timestamptz
     ORDER BY e.occurred_at, e.id`);
  const compares = await db.execute<{
    day: string;
    pair: string;
    created_at: Date | string;
  }>(sql`
    SELECT day::text AS day, array_to_string(product_ids, ':') AS pair, created_at
      FROM league_comparison
     WHERE user_id = ${userId} AND created_at >= ${from}::timestamptz ORDER BY created_at, id`);
  const saved = await db.execute<{ at: Date | string }>(sql`
    SELECT created_at AS at FROM saved_item
     WHERE user_id = ${userId} AND created_at >= ${from}::timestamptz ORDER BY 1`);
  const alerted = await db.execute<{ at: Date | string }>(sql`
    SELECT created_at AS at FROM alert
     WHERE user_id = ${userId} AND kind = 'price_drop' AND created_at >= ${from}::timestamptz
     ORDER BY 1`);
  const bugs = await db.execute<{ at: Date | string }>(sql`
    SELECT decided_at AS at FROM mp_report
     WHERE user_id = ${userId} AND status = 'approved'
    UNION ALL
    SELECT a.decided_at FROM mp_feedback_award a JOIN feedback f ON f.id = a.feedback_id
     WHERE f.user_id = ${userId} AND a.kind = 'bug'`);
  const firstDay = (rows: readonly { at: Date | string }[]) => {
    const row = rows.find((item) => open(new Date(item.at)));
    return row ? istanbulDay(new Date(row.at)) : null;
  };
  const counted = researches.rows.filter((row) => open(new Date(row.occurred_at)));
  return {
    researches: counted.map((row) => ({
      day: row.day,
      slot: row.slot,
      flavor: row.flavor,
      productId: Number(row.product_id),
    })),
    streakDays: [...new Set(researches.rows.map((row) => row.day))].sort(),
    compares: compares.rows.filter((row) => open(new Date(row.created_at))),
    saved: firstDay(saved.rows),
    alerted: firstDay(alerted.rows),
    // Arastirmanin ilk urununun kategorisi: tek sonuc listesi on kategori saydirmasin.
    categories: new Set(counted.flatMap((row) => (row.category_id ? [row.category_id] : []))).size,
    bugs: bugs.rows.filter((row) => open(new Date(row.at))).length,
  };
}

export function mpProgress(facts: MpFacts): Record<AchievementMetric, number> {
  return {
    researches: facts.researches.length,
    days: new Set(facts.researches.map((row) => row.day)).size,
    categories: facts.categories,
    images: facts.researches.filter((row) => row.flavor === "image").length,
    pairs: new Set(facts.compares.map((row) => row.pair)).size,
    bugs: facts.bugs,
  };
}

/** Kapali bildirim modulunun basarimi hedef olarak gosterilmez ve odenmez. */
export const achievementsFor = (env: Env) =>
  ACHIEVEMENTS.filter((item) => item.metric !== "bugs" || isReportEnabled(env));

/** Davetlinin farkli arastirma gunleri (ilk ani ile), davetten sonra. */
async function inviteeDays(tx: Database, inviteeId: number, since: Date) {
  const rows = await tx.execute<{ day: string; at: Date | string }>(sql`
    SELECT day::text AS day, min(occurred_at) AS at FROM league_event
     WHERE user_id = ${inviteeId} AND kind = 'research' AND counted
       AND occurred_at >= ${since.toISOString()}::timestamptz
     GROUP BY day ORDER BY day`);
  return rows.rows.map((row) => ({ day: row.day, at: new Date(row.at) }));
}

async function inviteCandidates(
  tx: Database,
  userId: number,
  open: Open,
  env: Env,
): Promise<Candidate[]> {
  if (!isInviteMpEnabled(env)) return [];
  const start = mpStartedAt(env);
  const referrals = await tx.execute<{
    id: string;
    inviter_user_id: string | null;
    invitee_user_id: string;
    created_at: Date | string;
    registered_at: Date | string;
  }>(sql`
    SELECT r.id, r.inviter_user_id, r.invitee_user_id, r.created_at, u.created_at AS registered_at
      FROM referral r JOIN app_user u ON u.id = r.invitee_user_id
     WHERE (r.inviter_user_id = ${userId} OR r.invitee_user_id = ${userId})
       AND NOT EXISTS (SELECT 1 FROM mp_invite_block b WHERE b.referral_id = r.id)`);
  const out: (Candidate & { at: Date })[] = [];
  for (const row of referrals.rows) {
    const createdAt = new Date(row.created_at);
    // Program baslamadan once acilan davet odenmez.
    if (start && createdAt < start) continue;
    const id = Number(row.id);
    const inviteeId = Number(row.invitee_user_id);
    // 18+ beyani olmayan davetlinin adimi davet edene puan sayilmaz (karar 0387).
    if (inviteeId !== userId && !(await adultDeclaredAt(tx, inviteeId))) continue;
    const days = await inviteeDays(tx, inviteeId, createdAt);
    const add = (key: string, amount: number, at: Date | undefined) => {
      if (at && open(at)) out.push({ key, category: "invite", amount, day: istanbulDay(at), at });
    };
    if (inviteeId === userId) {
      add(`invitee:${id}`, MP_INVITE.invitee, days[0]?.at);
      continue;
    }
    add(`invite:${id}:first`, MP_INVITE.first, days[0]?.at);
    add(`invite:${id}:days3`, MP_INVITE.days3, days[2]?.at);
    add(`invite:${id}:days7`, MP_INVITE.days7, days[6]?.at);
    const last = addDays(istanbulDay(new Date(row.registered_at)), MP_INVITE.window - 1);
    add(`invite:${id}:days15`, MP_INVITE.days15, days.filter((item) => item.day <= last)[14]?.at);
    const purchase = await tx.execute<{ at: Date | string | null }>(sql`
      SELECT min(v.occurred_at) AS at FROM conversion v JOIN click k ON k.id = v.click_id
       WHERE k.user_id = ${inviteeId} AND v.status IN ('confirmed', 'paid')
         AND coalesce(v.commission, 0) > 0
         AND v.occurred_at >= ${createdAt.toISOString()}::timestamptz`);
    const at = purchase.rows[0]?.at;
    add(`invite:${id}:purchase`, MP_INVITE.purchase, at ? new Date(at) : undefined);
  }
  // Aylik kontenjan olay sirasina gore dolar.
  return out.sort((a, b) => a.at.getTime() - b.at.getTime() || a.key.localeCompare(b.key));
}

async function candidates(
  tx: Database,
  userId: number,
  member: MpMemberRow,
  facts: MpFacts,
  open: Open,
  now: Date,
  env: Env,
): Promise<Candidate[]> {
  const today = istanbulDay(now);
  const out: Candidate[] = [];
  const once = (key: OneTimeKey, day: string | null | undefined) => {
    const task = ONE_TIME_TASKS.find((item) => item.key === key);
    if (task && day) out.push({ key: `once:${key}`, category: "one_time", amount: task.mp, day });
  };
  const contribution = (key: string, amount: number, at: Date | string) => {
    const when = new Date(at);
    if (open(when)) {
      out.push({ key, category: "contribution", amount, day: istanbulDay(when) });
    }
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

  const openDays = new Set(facts.researches.map((row) => row.day));
  for (const hit of computeStreak(facts.streakDays, today).hits) {
    if (openDays.has(hit.day)) {
      out.push({ key: `streak:${hit.day}`, category: "streak", amount: hit.mp, day: hit.day });
    }
  }

  const from = member.joinedAt.toISOString();
  const ratings = await tx.execute<{ message_id: string; created_at: Date | string }>(sql`
    SELECT f.message_id, f.created_at FROM chat_result_feedback f
      JOIN conversation c ON c.id = f.conversation_id
     WHERE c.user_id = ${userId} AND f.created_at >= ${from}::timestamptz
     ORDER BY f.created_at, f.message_id`);
  for (const row of ratings.rows) {
    contribution(`rating:${row.message_id}`, MP_CONTRIBUTION.rating, row.created_at);
  }
  const surveys = await tx.execute<{
    form_id: string;
    slug: string;
    submitted_at: Date | string;
  }>(sql`
    SELECT r.form_id, f.slug, min(r.submitted_at) AS submitted_at
      FROM form_response r JOIN form f ON f.id = r.form_id
     WHERE r.user_id = ${userId} AND r.submitted_at >= ${from}::timestamptz
     GROUP BY r.form_id, f.slug ORDER BY 3, 1`);
  for (const row of surveys.rows) {
    if (row.slug === PREFERENCES_FORM) {
      // Katilimdan once tamamlanan tercih yeniden yaptirilmaz ve odenmez.
      const before = await tx.execute(sql`
        SELECT 1 FROM form_response WHERE user_id = ${userId} AND form_id = ${row.form_id}
           AND submitted_at < ${from}::timestamptz LIMIT 1`);
      const at = new Date(row.submitted_at);
      if (before.rows.length === 0 && open(at)) once("prefs", istanbulDay(at));
      continue;
    }
    contribution(`survey:${row.form_id}`, MP_CONTRIBUTION.survey, row.submitted_at);
  }
  if (isReportEnabled(env)) {
    // Onay ani esastir (sinirlar onay zamanina gore).
    const reports = await tx.execute<{ id: string; kind: string; decided_at: Date | string }>(sql`
      SELECT id, kind, decided_at FROM mp_report
       WHERE user_id = ${userId} AND status = 'approved' ORDER BY decided_at, id`);
    for (const row of reports.rows) {
      contribution(`report:${row.kind}:${row.id}`, MP_CONTRIBUTION.report, row.decided_at);
    }
    const awards = await tx.execute<{
      feedback_id: string;
      kind: keyof typeof MP_FEEDBACK_PER_MONTH;
      decided_at: Date | string;
    }>(sql`
      SELECT a.feedback_id, a.kind, a.decided_at FROM mp_feedback_award a
        JOIN feedback f ON f.id = a.feedback_id
       WHERE f.user_id = ${userId} ORDER BY a.decided_at, a.feedback_id`);
    for (const row of awards.rows) {
      contribution(
        `feedback:${row.kind}:${row.feedback_id}`,
        MP_CONTRIBUTION[row.kind],
        row.decided_at,
      );
    }
  }
  out.push(...(await inviteCandidates(tx, userId, open, env)));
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
    const [kind = "", sub = ""] = candidate.key.split(":");
    const inWeek = (prefix: string) =>
      same.filter((row) => row.key.startsWith(prefix) && weekStartOf(row.day) === week).length;
    if (kind === "rating" && inWeek("rating:") >= MP_CAPS.ratingsPerWeek) return 0;
    if (kind === "report" && inWeek(`report:${sub}:`) >= MP_REPORTS_PER_WEEK) return 0;
    if (
      kind === "feedback" &&
      inMonth.filter((row) => row.key.startsWith(`feedback:${sub}:`)).length >=
        MP_FEEDBACK_PER_MONTH[sub as keyof typeof MP_FEEDBACK_PER_MONTH]
    ) {
      return 0;
    }
    left = Math.min(left, MP_CAPS.contributionPerMonth - sum(inMonth));
  } else if (candidate.category === "invite" && candidate.key.startsWith("invite:")) {
    const referralOf = (key: string) => key.split(":")[1];
    const mine = same.filter((row) => row.key.startsWith("invite:"));
    const month_ = mine.filter((row) => row.day.startsWith(month));
    const invitees = new Set(month_.map((row) => referralOf(row.key)));
    if (!invitees.has(referralOf(candidate.key)) && invitees.size >= MP_INVITE.invitees) return 0;
    left = Math.min(
      left,
      MP_INVITE.perMonth - sum(month_),
      MP_INVITE.perInvitee -
        sum(mine.filter((row) => referralOf(row.key) === referralOf(candidate.key))),
    );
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
  // Butun kazanim yollari buradan gecer: 18+ beyani yoksa hicbir sey yazilmaz (karar 0387).
  const declaredAt = await adultDeclaredAt(db, userId);
  if (!declaredAt) return;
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
    // Beyandan onceki hareket odenmez.
    const since = countsFrom(member.joinedAt, declaredAt);
    const open = await readOpen(tx, userId, since);
    const facts = await loadMpFacts(tx, userId, since, open);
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
    for (const candidate of await candidates(
      tx,
      userId,
      { ...member, joinedAt: since },
      facts,
      open,
      now,
      env,
    )) {
      await pay(candidate);
    }
    const progress = mpProgress(facts);
    for (const achievement of achievementsFor(env)) {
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
    await reverseBlockedInvites(tx, userId, now);
    if (isPurchaseMpEnabled(env)) await reconcilePurchases(tx, userId, open, now);
    await tx.execute(sql`
      UPDATE mp_member SET synced_at = ${now.toISOString()}::timestamptz WHERE user_id = ${userId}`);
  });
}

/** Karsi kayit: hareket silinmez. Ayni kayit ikinci kez geri alinmaz. */
async function insertEntry(
  tx: Database,
  userId: number,
  key: string,
  category: "purchase" | "reversal",
  amount: number,
  now: Date,
): Promise<void> {
  await tx.execute(sql`
    INSERT INTO mp_ledger (user_id, award_key, category, amount, day, created_at)
    VALUES (${userId}, ${key}, ${category}, ${amount}, ${istanbulDay(now)}::date,
            ${now.toISOString()}::timestamptz)
    ON CONFLICT DO NOTHING`);
}

async function reverseBlockedInvites(tx: Database, userId: number, now: Date): Promise<void> {
  const rows = await tx.execute<{ award_key: string; amount: number }>(sql`
    SELECT l.award_key, l.amount FROM mp_ledger l
      JOIN mp_invite_block b
        ON b.status = 'cancelled' AND l.category = 'invite'
       AND split_part(l.award_key, ':', 2) = b.referral_id::text
     WHERE l.user_id = ${userId}`);
  for (const row of rows.rows) {
    await insertEntry(
      tx,
      userId,
      `reversal:${row.award_key}`,
      "reversal",
      -Number(row.amount),
      now,
    );
  }
}

/** Kullanilabilir bakiye: defter toplami eksi ayrilmis (bekleyen ya da belirsiz) odul talepleri. */
export async function availableMp(db: Database, userId: number): Promise<number> {
  const result = await db.execute<{ n: string }>(sql`
    SELECT (SELECT coalesce(sum(amount), 0) FROM mp_ledger WHERE user_id = ${userId})
         - (SELECT coalesce(sum(amount), 0) FROM mp_redemption
             WHERE user_id = ${userId} AND status IN ('reserved', 'unknown')) AS n`);
  return Number(result.rows[0]?.n ?? 0);
}

/**
 * Kesinlesen komisyon defterle esitlenir: artis yeni hareket, iptal/kismi iade karsi kayit.
 * Harcanmis puani eksiye dusurecek iade islenmez (borc uretilmez); yonetim raporunda incelemede
 * gorunur. `pending` harcanamaz ve deftere yazilmaz.
 */
async function reconcilePurchases(
  tx: Database,
  userId: number,
  open: Open,
  now: Date,
): Promise<void> {
  const rows = await tx.execute<{
    id: string;
    commission: string | null;
    status: string;
    occurred_at: Date | string;
    credited: string;
    entries: string;
  }>(sql`
    SELECT v.id, v.commission, v.status, v.occurred_at,
           coalesce(sum(l.amount), 0) AS credited, count(l.id) AS entries
      FROM conversion v
      JOIN click k ON k.id = v.click_id
      LEFT JOIN mp_ledger l
        ON l.user_id = k.user_id
       AND (l.award_key LIKE 'purchase:' || v.id || ':%'
            OR l.award_key LIKE 'reversal:purchase:' || v.id || ':%')
     WHERE k.user_id = ${userId} AND v.status <> 'pending'
     GROUP BY v.id
     ORDER BY v.occurred_at, v.id`);
  for (const row of rows.rows) {
    const credited = Number(row.credited);
    const paid = row.status === "confirmed" || row.status === "paid";
    const target = paid ? purchaseMp(Number(row.commission ?? 0)) : 0;
    const delta = target - credited;
    const key = `purchase:${row.id}:${row.entries}`;
    if (delta > 0 && open(new Date(row.occurred_at))) {
      await insertEntry(tx, userId, key, "purchase", delta, now);
    } else if (delta < 0 && (await availableMp(tx, userId)) >= -delta) {
      await insertEntry(tx, userId, `reversal:${key}`, "reversal", delta, now);
    }
  }
}

/**
 * Sunucu acilisinda cagrilir (bayraklar yalniz yeniden baslatmayla degisir): kazanamayan uyeye
 * aralik acilir, yeniden kazanabilene kapatilir.
 */
export async function recordMpPauses(
  db: Database,
  env: Env = process.env,
  now: Date = new Date(),
): Promise<void> {
  const members = await db.execute<{ user_id: string; paused: boolean }>(sql`
    SELECT m.user_id, p.user_id IS NOT NULL AS paused FROM mp_member m
      LEFT JOIN mp_pause p ON p.user_id = m.user_id AND p.paused_to IS NULL`);
  const at = now.toISOString();
  for (const row of members.rows) {
    const userId = Number(row.user_id);
    const earning = isMpEarning(userId, env);
    if (!earning && !row.paused) {
      await db.execute(sql`
        INSERT INTO mp_pause (user_id, paused_from) VALUES (${userId}, ${at}::timestamptz)
        ON CONFLICT DO NOTHING`);
    } else if (earning && row.paused) {
      await db.execute(sql`
        UPDATE mp_pause SET paused_to = ${at}::timestamptz
         WHERE user_id = ${userId} AND paused_to IS NULL`);
    }
  }
}
