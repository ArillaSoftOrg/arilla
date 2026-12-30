import type { Database } from "@arilla/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withoutColorEquivalents } from "../colors.ts";
import { search } from "../search.ts";
import { COLOR_EQUIVALENT_MIN_RESULTS, createPostgresSearchProvider } from "./postgres-provider.ts";
import type { SearchQuery } from "./types.ts";

vi.mock("../search.ts", () => ({ search: vi.fn() }));

const colourSlots = [
  ["gri", "grey", "gray"],
  ["kaban", "coat"],
];
const query = (slots: string[][]) =>
  ({
    text: "gri kaban",
    slots,
    filters: {},
    sort: "balanced",
    limit: 30,
    offset: 0,
  }) as unknown as SearchQuery;

const searched = () =>
  vi.mocked(search).mock.calls.map((call) => (call[1].text_slots ?? [])[0] as string[]);

function totals(...values: number[]) {
  for (const total of values)
    vi.mocked(search).mockResolvedValueOnce({ items: [], total } as never);
}

describe("renk esdegerleri yalniz sonuc az kalinca aranir", () => {
  beforeEach(() => vi.mocked(search).mockReset());

  it("yalniz renk karsiliklarini cikarir", () => {
    expect(withoutColorEquivalents(colourSlots)).toEqual([["gri"], ["kaban", "coat"]]);
    expect(withoutColorEquivalents([["kaban", "coat"]])).toBeNull();
    expect(withoutColorEquivalents([["gri"]])).toBeNull();
  });

  it("yazilan kelime yetiyorsa tek arama yapar", async () => {
    totals(COLOR_EQUIVALENT_MIN_RESULTS);
    await createPostgresSearchProvider({} as Database).search(query(colourSlots));
    expect(searched()).toEqual([["gri"]]);
  });

  it("sonuc azsa esdegerlerle bir kez daha arar", async () => {
    totals(3, 40);
    const page = await createPostgresSearchProvider({} as Database).search(query(colourSlots));
    expect(searched()).toEqual([["gri"], ["gri", "grey", "gray"]]);
    expect(page.total).toBe(40);
  });

  it("genis arama bir sey eklemiyorsa ilk sonuc kalir", async () => {
    totals(3, 0);
    const page = await createPostgresSearchProvider({} as Database).search(query(colourSlots));
    expect(page.total).toBe(3);
  });

  it("renksiz sorguda davranis degismez", async () => {
    totals(1);
    await createPostgresSearchProvider({} as Database).search(query([["kaban", "coat"]]));
    expect(searched()).toEqual([["kaban", "coat"]]);
  });
});
