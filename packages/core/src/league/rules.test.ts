import { describe, expect, it } from "vitest";
import { evaluateWeek, LEAGUE_RULES, rulesForWeek } from "./rules.ts";
import { isSameResearch, researchSignature, signatureKey } from "./signature.ts";
import { leagueStatus } from "./status.ts";
import { startOfDay, weekStartOf } from "./week.ts";

const rules = rulesForWeek("2027-01-04");
const names = rules.tiers.map((tier) => tier.name);
const at = (name: string) => names.indexOf(name);

describe("hafta kapanisi", () => {
  it.each([
    ["İlk Adım", 0, 0, "İlk Adım", false],
    ["İlk Adım", 10, 1, "İlk Adım", false],
    ["İlk Adım", 10, 2, "Meraklı", false],
    ["İlk Adım", 70, 7, "Meraklı", false],
    ["Meraklı", 0, 0, "İlk Adım", false],
    ["Araştırmacı", 8, 1, "Meraklı", false],
    ["Araştırmacı", 10, 1, "Araştırmacı", false],
    ["Araştırmacı", 30, 3, "Araştırmacı", false],
    ["Araştırmacı", 30, 4, "Kaşif", false],
    ["Uzman", 50, 5, "Usta Kaşif", false],
    ["Usta Kaşif", 60, 6, "Efsane", false],
    ["Efsane", 38, 4, "Usta Kaşif", false],
    ["Efsane", 40, 4, "Efsane", false],
    ["Efsane", 60, 6, "Efsane", true],
  ])("%s, %i LP, %i gün → %s", (from, lp, activeDays, to, peak) => {
    const result = evaluateWeek(rules, { league: at(from), lp, activeDays });
    expect(names[result.leagueAfter]).toBe(to);
    expect(result.peak).toBe(peak);
  });

  it("her eşiğin bir altı, kendisi, bir üstü ve eksik gün", () => {
    rules.tiers.forEach((tier, league) => {
      const run = (lp: number, activeDays: number) =>
        evaluateWeek(rules, { league, lp, activeDays }).leagueAfter - league;
      if (league > 0) {
        expect(run(tier.keepLp - 1, 7)).toBe(-1);
        expect(run(tier.keepLp, 0)).toBe(0);
        expect(run(tier.keepLp + 1, 0)).toBe(0);
      }
      if (tier.promoteLp !== null && tier.promoteDays !== null) {
        expect(run(tier.promoteLp - 1, 7)).toBe(0);
        expect(run(tier.promoteLp, tier.promoteDays)).toBe(1);
        expect(run(tier.promoteLp + 1, tier.promoteDays)).toBe(1);
        expect(run(tier.promoteLp, tier.promoteDays - 1)).toBe(0);
      }
    });
  });

  it("kapalı haftada düşüş yok; İlk Adım'ın altı yok", () => {
    expect(evaluateWeek(rules, { league: 3, lp: 0, activeDays: 0, exempt: true })).toEqual({
      outcome: "exempt",
      leagueAfter: 3,
      peak: false,
    });
    expect(evaluateWeek(rules, { league: 0, lp: 0, activeDays: 0 }).leagueAfter).toBe(0);
  });

  it("en üst lige altı kusursuz haftada erişilir", () => {
    let league = 0;
    for (let week = 0; week < 6; week++) {
      league = evaluateWeek(rules, { league, lp: 70, activeDays: 7 }).leagueAfter;
    }
    expect(names[league]).toBe("Efsane");
    expect(LEAGUE_RULES[0]?.lp).toEqual({ research1: 5, research2: 2, action: 3 });
  });
});

describe("İstanbul haftası", () => {
  it("pazartesi 00.00 yeni haftadır; yıl sonu aynı haftada kalır", () => {
    expect(weekStartOf("2027-01-04")).toBe("2027-01-04");
    expect(weekStartOf("2027-01-03")).toBe("2026-12-28");
    expect(weekStartOf("2026-12-31")).toBe("2026-12-28");
    expect(startOfDay("2027-01-04").toISOString()).toBe("2027-01-03T21:00:00.000Z");
  });
});

describe("aynı amaç", () => {
  const key = (query: string, extra = {}) => signatureKey(researchSignature({ query, ...extra }));
  const same = (stored: string, query: string, extra = {}) =>
    isSameResearch(stored, researchSignature({ query, ...extra }));

  it("harf, boşluk, noktalama, sıra ve tek harflik yazım aynı sayılır", () => {
    const stored = key("Kablosuz Kulaklık", { priceMax: 3000 });
    expect(same(stored, "  kablosuz,  kulaklik! ", { priceMax: 3000 })).toBe(true);
    expect(same(stored, "kulaklık kablosuz", { priceMax: 3100 })).toBe(true);
    expect(same(stored, "kablosuz kulaklk", { priceMax: 3000 })).toBe(true);
  });

  it("model, bütçe, marka ya da ürün sınıfı farkı yeni amaçtır", () => {
    expect(same(key("iphone 15"), "iphone 16")).toBe(false);
    expect(same(key("kulaklık", { priceMax: 3000 }), "kulaklık", { priceMax: 8000 })).toBe(false);
    expect(same(key("kulaklık", { brand: "Sony" }), "kulaklık")).toBe(false);
    expect(same(key("kadın kaban"), "kablosuz kulaklık")).toBe(false);
  });
});

describe("durum metni", () => {
  const base = { league: 2, lp: 0, activeDays: 0, todayLp: 0, todayActive: false, futureDays: 6 };
  const text = (over: Partial<typeof base>) => leagueStatus(rules, { ...base, ...over }).message;

  it("görev dosyasındaki örnekler", () => {
    expect(text({ league: 0 })).toBe("İlk araştırmanı tamamlayarak 5 LP kazanabilirsin.");
    expect(text({ lp: 6, activeDays: 1 })).toBe("Araştırmacı ligini korumak için 4 LP kaldı.");
    expect(text({ lp: 24, activeDays: 3 })).toBe(
      "Ligini korudun. Kaşif için 6 LP ve 1 aktif gün kaldı.",
    );
    expect(text({ lp: 30, activeDays: 3 })).toBe(
      "Puanın yeterli. 1 farklı günde daha araştırma yap.",
    );
    expect(text({ lp: 27, activeDays: 4 })).toBe(
      "Aktif gün hedefin tamamlandı. Yükselmek için 3 LP kaldı.",
    );
    expect(text({ lp: 30, activeDays: 4 })).toBe(
      "Koşulları tamamladın. Pazartesi Kaşif ligine geçeceksin.",
    );
  });

  it("erişilemeyen hedef söylenir, bugün kullanılan hak düşülür", () => {
    expect(text({ lp: 10, activeDays: 1, todayLp: 10, todayActive: true, futureDays: 0 })).toBe(
      "Ligini korudun. Bu hafta yükselme hedefi artık tamamlanamıyor.",
    );
    expect(text({ lp: 0, todayLp: 0, futureDays: 0, league: 5 })).toBe(
      "Bu hafta koruma hedefi artık tamamlanamıyor. Rozetlerin korunur.",
    );
    expect(leagueStatus(rules, { ...base, lp: 10, todayLp: 10, todayActive: true }).note).toBe(
      "Bugünkü 10 LP'yi tamamladın. Yeni görevler yarın açılacak.",
    );
  });
});
