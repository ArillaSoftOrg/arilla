import { describe, expect, it } from "vitest";
import {
  orderShowcaseMembers,
  previewShowcaseSelection,
  type ShowcaseCandidate,
  selectShowcases,
  showcasePhase,
} from "./showcases.ts";

const NOW = new Date("2026-12-30T12:00:00Z");
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const make = (id: number, over: Partial<ShowcaseCandidate> = {}): ShowcaseCandidate => ({
  id,
  slug: `v${id}`,
  label: `Vitrin ${id}`,
  description: null,
  sortOrder: id * 10,
  isVisible: true,
  published: true,
  from: null,
  until: null,
  archivedAt: null,
  members: [{ trendId: 1, position: null }],
  ...over,
});

describe("showcasePhase", () => {
  it("arşiv, taslak ve pencere sınırları", () => {
    const base = { published: true, from: null, until: null, archivedAt: null };
    expect(showcasePhase(base, NOW)).toBe("live");
    expect(showcasePhase({ ...base, published: false }, NOW)).toBe("draft");
    expect(showcasePhase({ ...base, archivedAt: NOW }, NOW)).toBe("archived");
    expect(showcasePhase({ ...base, from: NOW }, NOW)).toBe("live");
    expect(showcasePhase({ ...base, from: day("2027-01-01") }, NOW)).toBe("scheduled");
    expect(showcasePhase({ ...base, until: NOW }, NOW)).toBe("ended");
  });
});

describe("selectShowcases", () => {
  it("boş, taslak, gizli, süresi dolmuş ve yalnız kamuya kapalı üyeli vitrin gösterilmez", () => {
    const shown = selectShowcases(
      [
        make(1, { members: [] }),
        make(2, { published: false }),
        make(3, { isVisible: false }),
        make(4, { until: day("2026-01-01") }),
        make(5, { members: [{ trendId: 99, position: 0 }] }),
        make(6),
      ],
      [1],
      3,
      NOW,
    );
    expect(shown.map((s) => s.slug)).toEqual(["v6"]);
  });

  it("vitrin sırasıyla en çok sınır kadar; sınır 0 hiçbirini göstermez", () => {
    const all = [make(3), make(1), make(4), make(2)];
    expect(selectShowcases(all, [1], 3, NOW).map((s) => s.slug)).toEqual(["v1", "v2", "v3"]);
    expect(selectShowcases(all, [1], 0, NOW)).toEqual([]);
  });

  it("aynı koleksiyon birden çok vitrinde yer alır (tekilleştirme yok)", () => {
    const shown = selectShowcases([make(1), make(2)], [1], 3, NOW);
    expect(shown.map((s) => s.trendIds)).toEqual([[1], [1]]);
  });

  it("konumu olanlar önce, kalanlar genel sırada; sabit üye sayısı", () => {
    const members = [
      { trendId: 1, position: null },
      { trendId: 2, position: 1 },
      { trendId: 3, position: 0 },
      { trendId: 4, position: null },
      { trendId: 5, position: null },
    ];
    expect(orderShowcaseMembers(members, [5, 4, 3, 2, 1])).toEqual([3, 2, 5, 4, 1]);
    const [only, plain] = selectShowcases([make(1, { members }), make(2)], [1, 2, 3, 4, 5], 3, NOW);
    expect(only).toMatchObject({ pinned: 2, trendIds: [3, 2, 1, 4, 5] });
    expect(plain?.pinned).toBe(0);
  });
});

describe("previewShowcaseSelection", () => {
  const list = [make(1), make(2, { published: false }), make(3), make(4)];
  const slugs = (targetId: number, limit: number) =>
    previewShowcaseSelection(list, [1], targetId, limit, NOW).map((s) => s.slug);

  it("taslak hedef canlı sırasındaki yerine girer", () => {
    expect(slugs(2, 3)).toEqual(["v1", "v2", "v3"]);
  });

  it("sınır dışındaki hedef görünen vitrinlerin ardına konur", () => {
    expect(slugs(4, 1)).toEqual(["v1", "v4"]);
  });

  it("gösterilebilir koleksiyonu olmayan hedef eklenmez", () => {
    expect(previewShowcaseSelection(list, [], 2, 3, NOW)).toEqual([]);
  });
});

describe("pinned", () => {
  it("yalnız konum verilmiş ve kamuya açık üyeler sayılır", () => {
    const members = [
      { trendId: 1, position: null },
      { trendId: 2, position: 0 },
      { trendId: 9, position: 1 },
    ];
    const [shown] = selectShowcases([make(1, { members })], [1, 2], 3, NOW);
    expect(shown?.trendIds).toEqual([2, 1]);
    expect(shown?.pinned).toBe(1);
  });
});
