import { describe, expect, it } from "vitest";
import { fillDays } from "./overview-sections.tsx";

describe("genel bakış günlük çıkış (0417)", () => {
  it("eksik günleri sıfır ekler, İstanbul takvimine göre eskiden yeniye sıralar", () => {
    // 22:30 UTC = İstanbul'da ertesi gün.
    const now = new Date("2026-03-10T22:30:00Z");
    expect(fillDays([{ day: "2026-03-10", clicks: 4 }], 3, now)).toEqual([
      { label: "2026-03-09", clicks: 0 },
      { label: "2026-03-10", clicks: 4 },
      { label: "2026-03-11", clicks: 0 },
    ]);
  });
});
