/** Karar 0283: `CHAT_CLARIFY_V2` bayragi (off | shadow | on). Varsayilan kapali. */
export type ClarifyV2Mode = "off" | "shadow" | "on";

export function clarifyV2Mode(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ClarifyV2Mode {
  const value = env.CHAT_CLARIFY_V2?.trim();
  return value === "on" || value === "shadow" ? value : "off";
}
