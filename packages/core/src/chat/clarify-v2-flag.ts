/** Karar 0283: `CHAT_CLARIFY_V2` bayragi (off | shadow | on). Varsayilan kapali. */
export type ClarifyV2Mode = "off" | "shadow" | "on";

export function clarifyV2Mode(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ClarifyV2Mode {
  const value = env.CHAT_CLARIFY_V2?.trim();
  return value === "on" || value === "shadow" ? value : "off";
}

/**
 * Karar 0294: kullanici bazli acilis. `CHAT_CLARIFY_V2=on` ve `CHAT_CLARIFY_V2_USERS` TANIMLIYSA yalniz listedeki
 * kullanicilar (`*` = herkes) `on` olur; digerleri `shadow` kalir (izlenir, davranis degismez). Liste hic
 * tanimli degilse bayrak eskisi gibi herkes icin gecerlidir; bu yuzden uretimde ONCE liste, SONRA `on` ayarlanir.
 */
export function clarifyV2ModeFor(
  userId: number,
  env: Readonly<Record<string, string | undefined>> = process.env,
): ClarifyV2Mode {
  const mode = clarifyV2Mode(env);
  if (mode !== "on" || env.CHAT_CLARIFY_V2_USERS === undefined) return mode;
  const users = env.CHAT_CLARIFY_V2_USERS.split(",").map((part) => part.trim());
  return users.includes("*") || users.includes(String(userId)) ? "on" : "shadow";
}
