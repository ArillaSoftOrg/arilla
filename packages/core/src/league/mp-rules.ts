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
export const MP_CONTRIBUTION = {
  rating: 1,
  survey: 10,
  report: 3,
  detailed: 10,
  feature: 20,
  bug: 20,
} as const;
/** Onay gerektiren geri bildirimlerin aylik adet siniri. */
export const MP_FEEDBACK_PER_MONTH = { detailed: 2, feature: 1, bug: 1 } as const;
export const MP_REPORTS_PER_WEEK = 2;

/** Gunluk gorevlerden fiilen kazanilabilen (koleksiyon gorevi kapali). */
export const MP_DAILY_REACHABLE = Object.values(MP_DAILY).reduce<number>((sum, mp) => sum + mp, 0);

export const MP_INVITE = {
  first: 5,
  days3: 10,
  days7: 15,
  days15: 20,
  purchase: 50,
  invitee: 20,
  perInvitee: 100,
  invitees: 5,
  perMonth: 500,
  /** 15 aktif gun hedefinin penceresi; kayit gunu birinci gundur. */
  window: 30,
} as const;

/** Siparis duzeyinde: net komisyon kurus / 50, asagi yuvarlanir (10 MP = 1 TL, komisyonun %20'si). */
export const purchaseMp = (commissionKurus: number): number =>
  Math.max(0, Math.floor(commissionKurus / 50));

export const MP_REDEEM_OPTIONS = [2500, 5000] as const;
export const MP_REDEEM_RULES = { accountDays: 30, activeDays: 15, everyDays: 30 } as const;
/** Harcanmaz; omur boyu onayli kazanimla bir kez acilir. */
export const MP_BADGE_AT = 250;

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
  {
    key: "prefs",
    title: "Alışveriş tercihlerini tamamla",
    mp: 10,
    href: "/anket/seni-taniyalim",
    newOnly: false,
  },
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

export type AchievementMetric = "researches" | "days" | "categories" | "images" | "pairs" | "bugs";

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
  ...family("bugs", [[10, 25, "10 onaylı hata bildirimi"]]),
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
