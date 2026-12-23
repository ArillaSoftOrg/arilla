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

/**
 * `TITLE_AUDIT_MODE` (karar 0261): `off` (varsayilan) hicbir sey okunmaz; `on` cevrimdisi baslik turu
 * denetimi (`product_title_type`) siralamaya girer. Yalniz `SEARCH_RULES_MODE=on` iken anlamlidir.
 */
export type TitleAuditMode = "off" | "on";

export function titleAuditMode(
  env: Readonly<Record<string, string | undefined>> = process.env,
): TitleAuditMode {
  return env.TITLE_AUDIT_MODE?.trim().toLowerCase() === "on" ? "on" : "off";
}

/**
 * `SEARCH_ROLE_FIT` (karar 0265): `off` (varsayilan) hicbir sey degismez; `on` aksesuar sorgusunda
 * "ana urunun yaninda paketle gelen" ya da "baska urun icin" basliklarin alakasi dusurulur. Yalniz
 * `SEARCH_RULES_MODE=on` iken anlamlidir (sinif/tur yuzeyleri kural setinden gelir).
 */
export type SearchRoleFitMode = "off" | "on";

export function searchRoleFitMode(
  env: Readonly<Record<string, string | undefined>> = process.env,
): SearchRoleFitMode {
  return env.SEARCH_ROLE_FIT?.trim().toLowerCase() === "on" ? "on" : "off";
}
