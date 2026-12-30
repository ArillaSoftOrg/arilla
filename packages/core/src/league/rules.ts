/**
 * Lig kurallari (docs/decisions/0381). Saf: veritabani, saat ya da bayrak okumaz.
 *
 * Kurallar surumludur ve surum HAFTA BASINDA secilir (`rulesForWeek`): devam eden haftanin
 * esikleri degismez, gecmis hafta yeniden hesaplanirken kendi surumuyle degerlendirilir.
 */
import type { LeagueWeekOutcome } from "@arilla/db";

export interface LeagueTier {
  key: string;
  name: string;
  /** Ek kurallarda kullanilan yonelme eki ("Kaşif ligine"). */
  keepLp: number;
  promoteLp: number | null;
  promoteDays: number | null;
}

export interface LeagueRules {
  version: number;
  /** Bu surumun ilk uygulandigi haftanin pazartesisi (YYYY-MM-DD). */
  effectiveFrom: string;
  tiers: readonly LeagueTier[];
  lp: { research1: number; research2: number; action: number };
  peak: { lp: number; days: number };
}

const V1: LeagueRules = {
  version: 1,
  effectiveFrom: "2000-01-03",
  tiers: [
    { key: "ilk-adim", name: "İlk Adım", keepLp: 0, promoteLp: 10, promoteDays: 2 },
    { key: "merakli", name: "Meraklı", keepLp: 5, promoteLp: 20, promoteDays: 3 },
    { key: "arastirmaci", name: "Araştırmacı", keepLp: 10, promoteLp: 30, promoteDays: 4 },
    { key: "kasif", name: "Kaşif", keepLp: 15, promoteLp: 40, promoteDays: 5 },
    { key: "uzman", name: "Uzman", keepLp: 20, promoteLp: 50, promoteDays: 5 },
    { key: "usta-kasif", name: "Usta Kaşif", keepLp: 30, promoteLp: 60, promoteDays: 6 },
    { key: "efsane", name: "Efsane", keepLp: 40, promoteLp: null, promoteDays: null },
  ],
  lp: { research1: 5, research2: 2, action: 3 },
  peak: { lp: 60, days: 6 },
};

/** Yeni surum SONA eklenir; eski surum degistirilmez. */
export const LEAGUE_RULES: readonly LeagueRules[] = [V1];

export const TOP_LEAGUE = 6;

export function rulesForWeek(weekStart: string): LeagueRules {
  return [...LEAGUE_RULES].reverse().find((rules) => rules.effectiveFrom <= weekStart) ?? V1;
}

export function tierOf(rules: LeagueRules, league: number): LeagueTier {
  const tier = rules.tiers[league];
  if (!tier) throw new Error(`unknown league ${league}`);
  return tier;
}

export function dailyLpCap(rules: LeagueRules): number {
  return rules.lp.research1 + rules.lp.research2 + rules.lp.action;
}

export interface WeekResult {
  outcome: LeagueWeekOutcome;
  leagueAfter: number;
  peak: boolean;
}

/** Hafta kapanisi: en fazla bir lig yukari ya da asagi. */
export function evaluateWeek(
  rules: LeagueRules,
  input: { league: number; lp: number; activeDays: number; exempt?: boolean },
): WeekResult {
  const tier = tierOf(rules, input.league);
  const peak =
    input.league === TOP_LEAGUE && input.lp >= rules.peak.lp && input.activeDays >= rules.peak.days;
  if (
    tier.promoteLp !== null &&
    tier.promoteDays !== null &&
    input.lp >= tier.promoteLp &&
    input.activeDays >= tier.promoteDays
  ) {
    return { outcome: "promoted", leagueAfter: input.league + 1, peak };
  }
  if (input.lp >= tier.keepLp || input.league === 0) {
    return { outcome: "held", leagueAfter: input.league, peak };
  }
  // Sistem o hafta kapaliysa dusus uygulanmaz.
  if (input.exempt) return { outcome: "exempt", leagueAfter: input.league, peak };
  return { outcome: "demoted", leagueAfter: input.league - 1, peak };
}
