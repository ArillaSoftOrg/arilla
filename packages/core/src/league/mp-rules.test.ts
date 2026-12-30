import { describe, expect, it } from "vitest";
import { ACHIEVEMENTS, computeStreak, ONE_TIME_TASKS } from "./mp-rules.ts";
import { grantable } from "./mp-store.ts";
import { addDays } from "./week.ts";

const run = (length: number) => Array.from({ length }, (_, i) => addDays("2026-03-01", i));

describe("manipuan kuralları", () => {
  it("seri eşikleri, 31. günde yeni döngü, boşlukta sıfırlanma", () => {
    const days = run(33);
    const streak = computeStreak(days, days[32] as string);
    expect(streak.hits.map((hit) => [hit.position, hit.mp])).toEqual([
      [3, 3],
      [7, 5],
      [14, 10],
      [21, 12],
      [30, 20],
      [3, 3],
    ]);
    expect(computeStreak(days, addDays(days[32] as string, 1)).current).toBe(33);
    expect(computeStreak(days, addDays(days[32] as string, 2))).toMatchObject({
      current: 0,
      best: 33,
    });
  });

  it("kalan kota kadar verir", () => {
    const row = (category: string, amount: number, day: string, key = "k") => ({
      category,
      amount,
      day,
      key,
    });
    const survey = {
      key: "survey:1",
      category: "contribution" as const,
      amount: 10,
      day: "2026-03-10",
    };
    expect(grantable(survey, [row("contribution", 45, "2026-03-02")])).toBe(5);
    expect(grantable(survey, [row("contribution", 50, "2026-02-28")])).toBe(10);
    const rating = {
      key: "rating:4",
      category: "contribution" as const,
      amount: 1,
      day: "2026-03-12",
    };
    const three = [1, 2, 3].map((i) => row("contribution", 1, "2026-03-10", `rating:${i}`));
    expect(grantable(rating, three)).toBe(0);
    const daily = { key: "d", category: "daily" as const, amount: 2, day: "2026-03-10" };
    expect(grantable(daily, [row("daily", 99, "2026-03-01")])).toBe(1);
  });

  it("görev toplamı ve başarım anahtarları", () => {
    // Belgedeki 100 MP'den kaynagi olmayanlar (mobil 15, koleksiyon 5) dusuk.
    expect(ONE_TIME_TASKS.reduce((sum, task) => sum + task.mp, 0)).toBe(80);
    expect(new Set(ACHIEVEMENTS.map((item) => item.key)).size).toBe(ACHIEVEMENTS.length);
  });
});

describe("manipuan asama 3 sinirlari", () => {
  const row = (key: string, category: string, amount: number, day: string) => ({
    key,
    category,
    amount,
    day,
  });
  const invite = (key: string, amount: number) => ({
    key,
    category: "invite" as const,
    amount,
    day: "2026-03-20",
  });

  it("davet: davetli basi 100, ayda 5 davetli", () => {
    const paid = [row("invite:1:days15", "invite", 90, "2026-02-01")];
    expect(grantable(invite("invite:1:purchase", 50), paid)).toBe(10);
    const five = [1, 2, 3, 4, 5].map((id) => row(`invite:${id}:first`, "invite", 5, "2026-03-02"));
    expect(grantable(invite("invite:6:first", 5), five)).toBe(0);
    expect(grantable(invite("invite:5:days3", 10), five)).toBe(10);
  });

  it("bildirim haftada 2, onayli hata ayda 1", () => {
    const item = (key: string) => ({
      key,
      category: "contribution" as const,
      amount: 3,
      day: "2026-03-20",
    });
    const two = [1, 2].map((id) => row(`report:price:${id}`, "contribution", 3, "2026-03-17"));
    expect(grantable(item("report:price:3"), two)).toBe(0);
    expect(grantable(item("report:link:3"), two)).toBe(3);
    const bug = [row("feedback:bug:1", "contribution", 20, "2026-03-02")];
    expect(grantable(item("feedback:bug:2"), bug)).toBe(0);
  });
});
