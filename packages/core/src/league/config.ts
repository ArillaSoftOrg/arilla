import { isFeatureUser } from "../access/feature-users.ts";

type Env = Readonly<Record<string, string | undefined>>;

/** `LEAGUE_ENABLED=on` + `LEAGUE_USERS` (hesap listesi; `*` = herkes). Varsayilan kapali. */
export function isLeagueEnabled(userId: number, env: Env = process.env): boolean {
  return env.LEAGUE_ENABLED === "on" && isFeatureUser("LEAGUE_USERS", userId, env);
}

/** Sistemin kapali oldugu haftalar (pazartesi tarihleri, virgullu): bu haftalarda dusus yok. */
export function leagueExemptWeeks(env: Env = process.env): ReadonlySet<string> {
  return new Set(
    (env.LEAGUE_EXEMPT_WEEKS ?? "")
      .split(",")
      .map((week) => week.trim())
      .filter((week) => /^\d{4}-\d{2}-\d{2}$/.test(week)),
  );
}

/** ManiPuan lig programina baglidir. `MP_ENABLED=on|readonly` + `MP_USERS`. Varsayilan kapali. */
export function isMpVisible(userId: number, env: Env = process.env): boolean {
  return (
    (env.MP_ENABLED === "on" || env.MP_ENABLED === "readonly") &&
    isLeagueEnabled(userId, env) &&
    isFeatureUser("MP_USERS", userId, env)
  );
}

export const isMpEarning = (userId: number, env: Env = process.env): boolean =>
  env.MP_ENABLED === "on" && isMpVisible(userId, env);

/** Hesap ve e-posta gorevleri yalniz bu andan sonraki olaylara odenir. */
export function mpStartedAt(env: Env = process.env): Date | null {
  const value = env.MP_STARTED_AT ? new Date(env.MP_STARTED_AT) : null;
  return value && !Number.isNaN(value.getTime()) ? value : null;
}

/** Asama 3 modulleri birbirinden bagimsiz, varsayilan kapali; hepsi ayrica MP'ye baglidir. */
export const isInviteMpEnabled = (env: Env = process.env): boolean =>
  env.INVITE_MP_ENABLED === "on";
export const isPurchaseMpEnabled = (env: Env = process.env): boolean =>
  env.PURCHASE_MP_ENABLED === "on";
export const isReportEnabled = (env: Env = process.env): boolean => env.REPORT_ENABLED === "on";
export const isRewardEnabled = (env: Env = process.env): boolean => env.REWARD_ENABLED === "on";
