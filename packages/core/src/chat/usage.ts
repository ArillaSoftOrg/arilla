/** "Kullanım sınırları" ekranı (karar 0350): sohbet mesajı havuzunun dört penceresi, yalnız okuma. */
import { QUOTA_WINDOWS, type QuotaWindow } from "../quota/policy.ts";
import { readQuotaUsage } from "../quota/redis-windows.ts";
import { quotaPeriod } from "../quota/windows.ts";
import { chatMessageLimits, chatTestQuotaLimits } from "./config.ts";

export interface ChatUsageWindow {
  window: QuotaWindow;
  used: number;
  limit: number;
  resetsAt: Date;
}

export async function getChatUsage(
  userId: number,
  now: Date = new Date(),
): Promise<ChatUsageWindow[]> {
  const limits = chatTestQuotaLimits(userId) ?? chatMessageLimits();
  const usage = await readQuotaUsage({ pool: "chat_message", subject: `user:${userId}`, now });
  return QUOTA_WINDOWS.map((window) => ({
    window,
    used: Math.min(usage[window], limits[window]),
    limit: limits[window],
    resetsAt: quotaPeriod(window, now).end,
  }));
}
