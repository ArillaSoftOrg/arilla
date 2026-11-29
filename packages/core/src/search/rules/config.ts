/**
 * `SEARCH_RULES_MODE` (karar 0225): `off` (varsayilan) mevcut 0170/0197 korumasi; `on` kural seti;
 * `shadow` sonucu degistirmez (kural plani yalniz gozlem icin hesaplanir).
 */
export type SearchRulesMode = "off" | "shadow" | "on";

export function searchRulesMode(
  env: Readonly<Record<string, string | undefined>> = process.env,
): SearchRulesMode {
  const value = env.SEARCH_RULES_MODE?.trim().toLowerCase();
  return value === "on" || value === "shadow" ? value : "off";
}
