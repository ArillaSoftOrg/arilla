/** Hesabim karti ve Ligim ekraninin tek okuma sozlesmesi (web ve mobil). */
import type { Database, LeagueEventKind, LeagueSlot, LeagueWeekOutcome } from "@arilla/db";
import { sql } from "drizzle-orm";
import { isLeagueEnabled } from "./config.ts";
import { rulesForWeek, tierOf } from "./rules.ts";
import { type LeagueStatus, leagueStatus } from "./status.ts";
import { syncLeague } from "./store.ts";
import { addDays, istanbulDay, startOfDay, weekDays, weekStartOf } from "./week.ts";

type Env = Readonly<Record<string, string | undefined>>;

export interface LeagueEntry {
  kind: LeagueEventKind;
  slot: LeagueSlot;
  lp: number;
  occurredAt: string;
  day: string;
}

export interface LeagueDayView {
  day: string;
  state: "active" | "today" | "missed" | "future" | "before_join";
  today: boolean;
  lp: number;
  entries: LeagueEntry[];
}

export interface LeagueTierView {
  index: number;
  key: string;
  name: string;
  keepLp: number;
  promoteLp: number | null;
  promoteDays: number | null;
  state: "current" | "reached" | "locked";
  reachedAt: string | null;
}

export interface LeagueWeekView {
  weekStart: string;
  weekEnd: string;
  before: string;
  after: string;
  lp: number;
  activeDays: number;
  keepLp: number;
  promoteLp: number | null;
  promoteDays: number | null;
  outcome: LeagueWeekOutcome;
  peak: boolean;
  corrected: boolean;
}

export interface LeagueTask {
  slot: LeagueSlot;
  lp: number;
  done: boolean;
}

export interface LeagueOverview {
  league: { index: number; key: string; name: string };
  best: { index: number; name: string };
  nextName: string | null;
  lp: number;
  activeDays: number;
  keepLp: number;
  promoteLp: number | null;
  promoteDays: number | null;
  weekStart: string;
  weekEnd: string;
  /** Yeni haftanin basladigi an (UTC ISO). */
  weekEndsAt: string;
  /** Gunun degistigi an: acik ekran bu anda veriyi yeniden okur. */
  nextDayAt: string;
  status: LeagueStatus;
  days: LeagueDayView[];
  tasks: LeagueTask[];
  tiers: LeagueTierView[];
  history: LeagueWeekView[];
  peakWeeks: number;
  totals: { activeDays: number; researches: number };
  entries: LeagueEntry[];
  /** Henuz gosterilmemis hafta sonucu (kacirilan haftalar tek ozet). */
  weeklyResult: { weekStart: string; message: string } | null;
}

const ENTRY_LIMIT = 100;

export async function getLeagueOverview(
  db: Database,
  userId: number,
  now: Date = new Date(),
  env: Env = process.env,
): Promise<LeagueOverview | null> {
  if (!isLeagueEnabled(userId, env)) return null;
  const member = await syncLeague(db, userId, now, env);
  const today = istanbulDay(now);
  const weekStart = weekStartOf(today);
  const rules = rulesForWeek(weekStart);
  const tier = tierOf(rules, member.league);

  const [events, weeks, badges, totals] = await Promise.all([
    db.execute<{
      kind: LeagueEventKind;
      slot: LeagueSlot;
      lp: number;
      occurred_at: Date | string;
      day: string;
    }>(sql`
      SELECT kind, slot, lp, occurred_at, day::text AS day FROM league_event
       WHERE user_id = ${userId} AND slot IS NOT NULL
       ORDER BY occurred_at DESC, id DESC LIMIT ${ENTRY_LIMIT}`),
    db.execute<{
      week_start: string;
      league_before: number;
      league_after: number;
      lp: number;
      active_days: number;
      keep_lp: number;
      promote_lp: number | null;
      promote_days: number | null;
      outcome: LeagueWeekOutcome;
      peak: boolean;
      revision: number;
    }>(sql`
      SELECT week_start::text AS week_start, league_before, league_after, lp, active_days,
             keep_lp, promote_lp, promote_days, outcome, peak, revision
        FROM league_week WHERE user_id = ${userId}
       ORDER BY week_start DESC LIMIT 104`),
    db.execute<{ league: number; reached_at: Date | string }>(sql`
      SELECT league, reached_at FROM league_badge WHERE user_id = ${userId}`),
    db.execute<{ week_lp: string; week_days: string; days: string; researches: string }>(sql`
      SELECT coalesce(sum(lp) FILTER (WHERE week_start = ${weekStart}::date), 0) AS week_lp,
             count(DISTINCT day) FILTER (WHERE week_start = ${weekStart}::date
                                           AND kind = 'research' AND counted) AS week_days,
             count(DISTINCT day) FILTER (WHERE kind = 'research' AND counted) AS days,
             count(*) FILTER (WHERE kind = 'research' AND counted) AS researches
        FROM league_event WHERE user_id = ${userId}`),
  ]);

  const entries: LeagueEntry[] = events.rows.map((row) => ({
    kind: row.kind,
    slot: row.slot,
    lp: Number(row.lp),
    occurredAt: new Date(row.occurred_at).toISOString(),
    day: row.day,
  }));
  const lp = Number(totals.rows[0]?.week_lp ?? 0);
  const activeDays = Number(totals.rows[0]?.week_days ?? 0);
  const todayEntries = entries.filter((entry) => entry.day === today);
  const todayLp = todayEntries.reduce((sum, entry) => sum + entry.lp, 0);
  const activeSet = new Set(
    entries.filter((entry) => entry.kind === "research").map((entry) => entry.day),
  );
  const joinDay = istanbulDay(member.joinedAt);
  const week = weekDays(weekStart);

  const days: LeagueDayView[] = week.map((day) => {
    const dayEntries = entries.filter((entry) => entry.day === day).reverse();
    const state = activeSet.has(day)
      ? "active"
      : day === today
        ? "today"
        : day > today
          ? "future"
          : day < joinDay
            ? "before_join"
            : "missed";
    return {
      day,
      state,
      today: day === today,
      lp: dayEntries.reduce((sum, entry) => sum + entry.lp, 0),
      entries: dayEntries,
    };
  });

  const reached = new Map(
    badges.rows.map((row) => [Number(row.league), new Date(row.reached_at).toISOString()]),
  );
  const nameOf = (weekStartDay: string, league: number) =>
    tierOf(rulesForWeek(weekStartDay), league).name;
  const history: LeagueWeekView[] = weeks.rows.map((row) => ({
    weekStart: row.week_start,
    weekEnd: addDays(row.week_start, 6),
    before: nameOf(row.week_start, Number(row.league_before)),
    after: nameOf(row.week_start, Number(row.league_after)),
    lp: Number(row.lp),
    activeDays: Number(row.active_days),
    keepLp: Number(row.keep_lp),
    promoteLp: row.promote_lp === null ? null : Number(row.promote_lp),
    promoteDays: row.promote_days === null ? null : Number(row.promote_days),
    outcome: row.outcome,
    peak: row.peak,
    corrected: Number(row.revision) > 1,
  }));

  const unseen = weeks.rows.filter(
    (row) => member.seenWeek === null || row.week_start > member.seenWeek,
  );
  let weeklyResult: LeagueOverview["weeklyResult"] = null;
  const latest = unseen[0];
  const oldest = unseen.at(-1);
  if (latest && oldest) {
    const from = Number(oldest.league_before);
    const to = Number(latest.league_after);
    const name = tier.name;
    // Aradaki en yüksek lig: çıkıp geri düşen kullanıcıya net fark sıfır olsa da düşüş söylenir.
    const peakSeen = Math.max(...unseen.map((row) => Number(row.league_after)), from);
    const message =
      to >= peakSeen && to > from
        ? `${name} ligine yükseldin. Yeni rozetin Başarımlar'da.`
        : to < peakSeen
          ? `Bu haftaya ${name} liginde başladın. Rozetlerin korundu.`
          : unseen.some((row) => Number(row.lp) > 0)
            ? `Bu haftaya ${name} liginde devam ediyorsun.`
            : null;
    if (message) weeklyResult = { weekStart: latest.week_start, message };
  }

  const slots = new Set(todayEntries.map((entry) => entry.slot));
  const tasks: LeagueTask[] = (
    [
      ["research_1", rules.lp.research1],
      ["research_2", rules.lp.research2],
      ["action", rules.lp.action],
    ] as const
  ).map(([slot, value]) => ({ slot, lp: value, done: slots.has(slot) }));

  return {
    league: { index: member.league, key: tier.key, name: tier.name },
    best: { index: member.bestLeague, name: tierOf(rules, member.bestLeague).name },
    nextName: rules.tiers[member.league + 1]?.name ?? null,
    lp,
    activeDays,
    keepLp: tier.keepLp,
    promoteLp: tier.promoteLp,
    promoteDays: tier.promoteDays,
    weekStart,
    weekEnd: addDays(weekStart, 6),
    weekEndsAt: startOfDay(addDays(weekStart, 7)).toISOString(),
    nextDayAt: startOfDay(addDays(today, 1)).toISOString(),
    status: leagueStatus(rules, {
      league: member.league,
      lp,
      activeDays,
      todayLp,
      todayActive: activeSet.has(today),
      futureDays: week.filter((day) => day > today).length,
    }),
    days,
    tasks,
    tiers: rules.tiers.map((item, index) => ({
      index,
      key: item.key,
      name: item.name,
      keepLp: item.keepLp,
      promoteLp: item.promoteLp,
      promoteDays: item.promoteDays,
      state: index === member.league ? "current" : reached.has(index) ? "reached" : "locked",
      reachedAt: reached.get(index) ?? null,
    })),
    history,
    peakWeeks: history.filter((item) => item.peak).length,
    totals: {
      activeDays: Number(totals.rows[0]?.days ?? 0),
      researches: Number(totals.rows[0]?.researches ?? 0),
    },
    entries,
    weeklyResult,
  };
}

/** Hafta sonucu mesaji gosterildi; ayni hafta ikinci kez gosterilmez. */
export async function markLeagueResultSeen(
  db: Database,
  userId: number,
  weekStart: string,
): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) return;
  await db.execute(sql`
    UPDATE league_member SET seen_week = greatest(coalesce(seen_week, ${weekStart}::date), ${weekStart}::date)
     WHERE user_id = ${userId}`);
}
