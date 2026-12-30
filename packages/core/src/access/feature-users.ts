/**
 * Karar 0331: internet araması, sohbet linki ve paylaşım için hesap listesi. Ana bayrak açık olsa da
 * liste yoksa/boşsa KİMSEYE açılmaz; `*` = girişsiz ziyaretçi dahil herkes (açıkça yazılırsa).
 */
export type FeatureUserListKey =
  | "WEB_SEARCH_USERS"
  | "CHAT_LINK_USERS"
  | "CHAT_SHARE_USERS"
  | "CHAT_EXTERNAL_SHADOW_USERS"
  | "CHAT_EXTERNAL_AUTO_USERS"
  | "LEAGUE_USERS"
  | "MP_USERS";

export function isFeatureUser(
  key: FeatureUserListKey,
  userId: number | null | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  const list = (env[key] ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (list.includes("*")) return true;
  return userId !== null && userId !== undefined && list.includes(String(userId));
}
