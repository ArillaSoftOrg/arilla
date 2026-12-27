/**
 * Karar 0331: internet araması, sohbet linki ve paylaşım için hesap listesi. Ana bayrak açık olsa da
 * liste yoksa/boşsa KİMSEYE açılmaz; `*` = herkes (açıkça yazılırsa).
 */
export type FeatureUserListKey = "WEB_SEARCH_USERS" | "CHAT_LINK_USERS" | "CHAT_SHARE_USERS";

export function isFeatureUser(
  key: FeatureUserListKey,
  userId: number | null | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  if (userId === null || userId === undefined) return false;
  const list = (env[key] ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return list.includes("*") || list.includes(String(userId));
}
