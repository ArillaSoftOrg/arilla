/** Karar 0283: `CHAT_CLARIFY_V2` bayragi (off | shadow | on). Varsayilan kapali. */
export type ClarifyV2Mode = "off" | "shadow" | "on";

export function clarifyV2Mode(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ClarifyV2Mode {
  const value = env.CHAT_CLARIFY_V2?.trim();
  return value === "on" || value === "shadow" ? value : "off";
}

/**
 * Karar 0294/0299: kullanici bazli acilis. `on` YALNIZ `CHAT_CLARIFY_V2_USERS` listesindeki kullanicilar
 * (`*` = herkes, yalniz acikca yazilirsa) icin gecerlidir; digerleri `shadow` kalir (izlenir, davranis
 * degismez). Liste tanimsiz, bos ya da bozuksa KIMSE `on` olmaz (genel aktivasyon yok).
 */
export function clarifyV2ModeFor(
  userId: number,
  env: Readonly<Record<string, string | undefined>> = process.env,
): ClarifyV2Mode {
  const mode = clarifyV2Mode(env);
  if (mode !== "on") return mode;
  const users = (env.CHAT_CLARIFY_V2_USERS ?? "").split(",").map((part) => part.trim());
  return users.includes("*") || users.includes(String(userId)) ? "on" : "shadow";
}
