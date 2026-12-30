/** ManiPuan kurallari (docs/decisions/0375). Saf: veritabani, saat ya da bayrak okumaz. */
import { addDays } from "./week.ts";

export const MP_CAPS = {
  dailyPerDay: 5,
  dailyPerMonth: 100,
  streakPer30Days: 50,
  contributionPerMonth: 50,
  ratingsPerWeek: 3,
} as const;

export const MP_DAILY = { research_1: 2, research_2: 1, compare: 1 } as const;
export const MP_CONTRIBUTION = { rating: 1, survey: 10 } as const;
export const STREAK_CYCLE = 30;
export const STREAK_MILESTONES: ReadonlyMap<number, number> = new Map([
  [3, 3],
  [7, 5],
  [14, 10],
  [21, 12],
  [30, 20],
]);

/**
 * Yalniz sunucu kaydindan dogrulanabilen tek seferlik gorevler. Alisveris tercihi, mobil ilk
 * kullanim ve koleksiyon icin guvenilir kaynak olmadigindan listede yoktur.
 */
export const ONE_TIME_TASKS = [
  { key: "account", title: "Hesabını oluştur", mp: 10, href: "/hesap", newOnly: true },
  { key: "email", title: "E-posta adresini doğrula", mp: 5, href: "/hesap", newOnly: true },
  { key: "chat", title: "İlk ürün sohbetini tamamla", mp: 10, href: "/", newOnly: false },
  { key: "image", title: "Fotoğrafla ilk araştırmanı yap", mp: 10, href: "/", newOnly: false },
  {
    key: "link",
    title: "Ürün bağlantısıyla ilk araştırmanı yap",
    mp: 10,
    href: "/",
    newOnly: false,
  },
  { key: "compare", title: "İki ürünü karşılaştır", mp: 10, href: "/", newOnly: false },
  { key: "alert", title: "İlk fiyat alarmını kur", mp: 10, href: "/", newOnly: false },
  { key: "save", title: "Bir ürünü kaydet", mp: 5, href: "/", newOnly: false },
] as const;
export type OneTimeKey = (typeof ONE_TIME_TASKS)[number]["key"];

export type AchievementMetric = "researches" | "days" | "categories" | "images" | "pairs";

const family = (metric: AchievementMetric, steps: readonly [number, number, string][]) =>
  steps.map(([threshold, mp, title]) => ({
    key: `${metric}:${threshold}`,
    metric,
    threshold,
    mp,
    title,
  }));

/** Her esik omur boyu bir kez. Anahtar surumden bagimsizdir; eski basarim yeniden odenmez. */
export const ACHIEVEMENTS = [
  ...family("researches", [
    [10, 5, "İlk seri"],
    [50, 10, "Derin keşif"],
    [100, 15, "Kişisel arşiv"],
    [250, 25, "Geniş ufuk"],
    [500, 40, "Uzun yol"],
    [1000, 75, "Bin araştırma"],
  ]),
  ...family("days", [
    [30, 10, "30 aktif gün"],
    [90, 20, "90 aktif gün"],
    [180, 40, "180 aktif gün"],
    [365, 100, "Bir yıl"],
  ]),
  ...family("categories", [[10, 10, "10 farklı kategori"]]),
  ...family("images", [[25, 10, "25 görsel araştırma"]]),
  ...family("pairs", [[50, 15, "50 farklı karşılaştırma"]]),
];

export interface StreakHit {
  day: string;
  position: number;
  mp: number;
}

export interface Streak {
  current: number;
  best: number;
  hits: StreakHit[];
}

/** `days`: sirali, tekil aktif gunler. Bugun bos olmasi dunku seriyi henuz bozmaz. */
export function computeStreak(days: readonly string[], today: string): Streak {
  let run = 0;
  let best = 0;
  let previous = "";
  const hits: StreakHit[] = [];
  for (const day of days) {
    run = previous && addDays(previous, 1) === day ? run + 1 : 1;
    previous = day;
    best = Math.max(best, run);
    const position = ((run - 1) % STREAK_CYCLE) + 1;
    const mp = STREAK_MILESTONES.get(position);
    if (mp) hits.push({ day, position, mp });
  }
  const alive = previous === today || previous === addDays(today, -1);
  return { current: alive ? run : 0, best, hits };
}
