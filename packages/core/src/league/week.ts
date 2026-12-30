/** Europe/Istanbul takvim haftasi: pazartesi 00.00 dahil, sonraki pazartesi haric. */
import { istanbulDay, nextResetAt } from "../entitlement/day.ts";

export { istanbulDay };

const DAY_MS = 86_400_000;

const dayNumber = (day: string): number => Date.parse(`${day}T00:00:00Z`) / DAY_MS;

export function addDays(day: string, count: number): string {
  return new Date((dayNumber(day) + count) * DAY_MS).toISOString().slice(0, 10);
}

export function weekStartOf(day: string): string {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

export function weekDays(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
}

/** Verilen Istanbul gununun 00.00'i (UTC an). */
export function startOfDay(day: string): Date {
  // Bir onceki gunun ogle vaktinden sonraki gece yarisi.
  return nextResetAt(new Date((dayNumber(day) - 0.5) * DAY_MS));
}
