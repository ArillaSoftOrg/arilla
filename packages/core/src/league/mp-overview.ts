/** ManiPuan ekranlarinin tek okuma sozlesmesi (web ve mobil). */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { isMpEarning, isMpVisible } from "./config.ts";
import {
  ACHIEVEMENTS,
  computeStreak,
  MP_CAPS,
  MP_DAILY,
  ONE_TIME_TASKS,
  STREAK_CYCLE,
  STREAK_MILESTONES,
} from "./mp-rules.ts";
import { loadMpFacts, type MpCategory, mpProgress, readMpMember, syncMp } from "./mp-store.ts";
import { addDays, istanbulDay } from "./week.ts";

type Env = Readonly<Record<string, string | undefined>>;

export interface MpEntry {
  key: string;
  category: MpCategory | "reversal";
  /** Hareketin insan tarafindan okunur nedeni. */
  reason: string;
  amount: number;
  createdAt: string;
}

export interface MpOverview {
  /** `false`: salt okunur kesinti modu; yeni hak islenmez. */
  earning: boolean;
  balance: number;
  today: { used: number; cap: number };
  month: { used: number; cap: number };
  daily: { key: string; title: string; mp: number; done: boolean }[];
  streak: {
    current: number;
    best: number;
    next: { day: number; mp: number } | null;
    used30: number;
    cap30: number;
  };
  oneTime: { key: string; title: string; mp: number; href: string; done: boolean }[];
  contribution: { used: number; cap: number };
  achievements: {
    key: string;
    title: string;
    mp: number;
    threshold: number;
    progress: number;
    unlockedAt: string | null;
  }[];
  entries: MpEntry[];
  /** Henuz kapatilmamis kazanimlar tek bildirimde. */
  notice: { count: number; total: number; lastId: number } | null;
}

const DAILY_TITLES = {
  research_1: "Günün ilk araştırması",
  research_2: "Günün ikinci araştırması",
  compare: "Günün ilk karşılaştırması",
} as const;

export function reasonOf(awardKey: string): string {
  const [kind = "", ...rest] = awardKey.split(":");
  const key = rest.join(":");
  if (kind === "once") return ONE_TIME_TASKS.find((task) => task.key === key)?.title ?? "Görev";
  if (kind === "daily") return DAILY_TITLES[rest[1] as keyof typeof DAILY_TITLES] ?? "Günlük görev";
  if (kind === "ach") return ACHIEVEMENTS.find((item) => item.key === key)?.title ?? "Başarım";
  if (kind === "streak") return "Kullanım serisi ödülü";
  if (kind === "rating") return "Sonuç değerlendirmesi";
  if (kind === "survey") return "Tamamlanan anket";
  return "Düzeltme";
}

export async function getMpOverview(
  db: Database,
  userId: number,
  now: Date = new Date(),
  env: Env = process.env,
): Promise<MpOverview | null> {
  if (!isMpVisible(userId, env)) return null;
  await syncMp(db, userId, { now, env });
  const member = await readMpMember(db, userId);
  const today = istanbulDay(now);
  const month = today.slice(0, 7);
  const facts = await loadMpFacts(db, userId, member?.joinedAt ?? now);
  const rows = (
    await db.execute<{
      id: string;
      award_key: string;
      category: MpCategory | "reversal";
      amount: number;
      day: string;
      created_at: Date | string;
    }>(sql`
      SELECT id, award_key, category, amount, day::text AS day, created_at FROM mp_ledger
       WHERE user_id = ${userId} ORDER BY id DESC`)
  ).rows.map((row) => ({ ...row, id: Number(row.id), amount: Number(row.amount) }));
  const unlocked = new Map(
    (
      await db.execute<{ key: string; unlocked_at: Date | string }>(sql`
        SELECT key, unlocked_at FROM mp_achievement WHERE user_id = ${userId}`)
    ).rows.map((row) => [row.key, new Date(row.unlocked_at).toISOString()]),
  );
  const sum = (filter: (row: (typeof rows)[number]) => boolean) =>
    rows.filter(filter).reduce((total, row) => total + row.amount, 0);
  const paid = new Set(rows.map((row) => row.award_key));

  const days = [...new Set(facts.researches.map((row) => row.day))].sort();
  const streak = computeStreak(days, today);
  const position = streak.current % STREAK_CYCLE;
  const next = [...STREAK_MILESTONES].find(([day]) => day > position);
  const used30 = sum((row) => row.category === "streak" && row.day >= addDays(today, -29));
  const progress = mpProgress(facts);
  const unseen = rows.filter((row) => row.id > (member?.seenLedger ?? 0) && row.amount > 0);

  return {
    earning: isMpEarning(userId, env),
    balance: sum(() => true),
    today: {
      used: sum((row) => row.category === "daily" && row.day === today),
      cap: MP_CAPS.dailyPerDay,
    },
    month: {
      used: sum((row) => row.category === "daily" && row.day.startsWith(month)),
      cap: MP_CAPS.dailyPerMonth,
    },
    daily: (Object.keys(MP_DAILY) as (keyof typeof MP_DAILY)[]).map((key) => ({
      key,
      title: DAILY_TITLES[key],
      mp: MP_DAILY[key],
      done: paid.has(`daily:${today}:${key}`),
    })),
    streak: {
      current: streak.current,
      best: streak.best,
      next: next ? { day: next[0], mp: next[1] } : null,
      used30,
      cap30: MP_CAPS.streakPer30Days,
    },
    // Eski hesaplara yeniden yaptirilamayacak gorev hedef olarak listelenmez.
    oneTime: ONE_TIME_TASKS.filter((task) => !task.newOnly || paid.has(`once:${task.key}`)).map(
      (task) => ({
        key: task.key,
        title: task.title,
        mp: task.mp,
        href: task.href,
        done: paid.has(`once:${task.key}`),
      }),
    ),
    contribution: {
      used: sum((row) => row.category === "contribution" && row.day.startsWith(month)),
      cap: MP_CAPS.contributionPerMonth,
    },
    achievements: ACHIEVEMENTS.map((item) => ({
      key: item.key,
      title: item.title,
      mp: item.mp,
      threshold: item.threshold,
      progress: Math.min(progress[item.metric], item.threshold),
      unlockedAt: unlocked.get(item.key) ?? null,
    })),
    entries: rows.slice(0, 100).map((row) => ({
      key: row.award_key,
      category: row.category,
      reason: reasonOf(row.award_key),
      amount: row.amount,
      createdAt: new Date(row.created_at).toISOString(),
    })),
    notice:
      unseen.length === 0
        ? null
        : {
            count: unseen.length,
            total: unseen.reduce((total, row) => total + row.amount, 0),
            lastId: Math.max(...unseen.map((row) => row.id)),
          },
  };
}

export async function markMpSeen(db: Database, userId: number, lastId: number): Promise<void> {
  if (!Number.isSafeInteger(lastId) || lastId <= 0) return;
  await db.execute(sql`
    UPDATE mp_member SET seen_ledger = greatest(seen_ledger, ${lastId}) WHERE user_id = ${userId}`);
}
