import { describe, expect, it } from "vitest";
import { compareForDedupe, pickDedupeTheme } from "./trend-term-dedupe.ts";

const t = (id: number, dedupeRank: number, sortOrder: number) => ({ id, dedupeRank, sortOrder });

describe("tema tekilleştirme sırası", () => {
  it("küçük dedupe_rank önce; sayfa sırası (sort_order) bundan bağımsız", () => {
    // sayfada ilk çizilen (sort 10) ama düşük öncelikli tema, sonra çizilen (sort 20) yüksek öncelikliye yenilir
    expect(pickDedupeTheme([t(1, 100, 10), t(2, 10, 20)])?.id).toBe(2);
  });
  it("eşitlikte sort_order, sonra id", () => {
    expect(pickDedupeTheme([t(5, 100, 30), t(3, 100, 20)])?.id).toBe(3);
    expect(pickDedupeTheme([t(9, 100, 20), t(4, 100, 20)])?.id).toBe(4);
  });
  it("giriş sırasından bağımsız ve deterministik; boş küme null", () => {
    const a = [t(1, 50, 5), t(2, 50, 5), t(3, 40, 99)];
    expect(pickDedupeTheme(a)?.id).toBe(3);
    expect(pickDedupeTheme([...a].reverse())?.id).toBe(3);
    expect(pickDedupeTheme([])).toBeNull();
    expect([t(2, 1, 1), t(1, 1, 1)].sort(compareForDedupe).map((x) => x.id)).toEqual([1, 2]);
  });
});
