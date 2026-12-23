import { describe, expect, it } from "vitest";
import { accessoryGuardFor } from "../rules/guard.ts";
import { searchWithFallback } from "./pipeline.ts";
import { type CatalogProduct, createFakeProvider, parsed } from "./test-catalog.ts";

const item = (id: number, title: string, category = "elektronik/telefon"): CatalogProduct => ({
  id,
  title,
  brand: null,
  category,
  price: 100_000,
});

const ACCESSORIES = [
  item(
    1,
    "Teknofone iPhone 15 Pro Max Uyumlu 35 Watt Hızlı Şarj Aleti Seti Adaptör + Type-C Kablo",
  ),
  item(2, "Baseus Type-C to Lightning iPhone 15 Şarj Kablosu 1m"),
  item(3, "iPhone 15 Şeffaf Silikon Kılıf"),
];
const PHONE = item(4, "Apple iPhone 15 128 GB Mavi");

async function titlesFor(catalog: CatalogProduct[], text: string, guarded: boolean) {
  const guard = accessoryGuardFor(text, undefined, { SEARCH_RULES_MODE: "on" });
  const outcome = await searchWithFallback(
    createFakeProvider(catalog),
    { parsed: parsed(text), sort: "balanced", page: 1, pageSize: 24 },
    guarded && guard.guard ? { isAccessoryTitle: guard.isAccessoryTitle } : {},
  );
  return { mode: outcome.mode, titles: outcome.items.map((i) => i.title) };
}

describe("ana urun aramasi aksesuarla doldurulmaz (karar 0292)", () => {
  it("yalniz aksesuar varsa liste bos doner", async () => {
    const result = await titlesFor(ACCESSORIES, "iphone 15", true);
    expect(result.mode).toBe("empty");
    expect(result.titles).toEqual([]);
  });

  it("gercek urun varsa yalniz o gelir", async () => {
    const result = await titlesFor([...ACCESSORIES, PHONE], "iphone 15", true);
    expect(result.titles).toEqual([PHONE.title]);
  });

  it("ana urun sayisi ne olursa olsun aksesuar listeye girmez", async () => {
    for (const count of [1, 3, 6, 10]) {
      const phones = Array.from({ length: count }, (_, k) =>
        item(10 + k, `Apple iPhone 15 ${128 * (k + 1)} GB`),
      );
      const result = await titlesFor([...ACCESSORIES, ...phones], "iphone 15", true);
      expect(result.titles.length).toBe(count);
      expect(result.titles.every((t) => t.startsWith("Apple iPhone 15"))).toBe(true);
    }
  });

  it("kontrol: kapi kapaliyken eski davranis (aksesuar listelenir)", async () => {
    const result = await titlesFor(ACCESSORIES, "iphone 15", false);
    expect(result.titles.length).toBe(3);
  });
});
