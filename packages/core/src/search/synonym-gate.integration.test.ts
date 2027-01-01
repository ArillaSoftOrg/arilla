/** Karar 0305: es anlamli bulanik eslesmez; yazim toleransi kullanicinin kelimesinde kalir. */

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getTestDb } from "../test-db.ts";
import { loadLexicon } from "./lexicon-repository.ts";
import { buildTextSlots, tokenMatchGate, tokenMatchLateral } from "./text-match.ts";

const db = getTestDb();

async function passes(slots: string[][], title: string): Promise<boolean> {
  const result = await db.execute(sql`
    SELECT ${tokenMatchGate(slots)} AS ok
    FROM (VALUES (${title}::text)) AS d(t)
    ${tokenMatchLateral(slots, sql`d.t`)}`);
  const rows = (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as {
    ok: boolean;
  }[];
  return rows[0]?.ok === true;
}

describe("es anlamli kapisi", () => {
  const cooler = [["laptop"], ["sogutucu", "cooler", "cooling pad"]];

  it("sozlukten gelen 'cooler' baslikta 'cool' ile eslesmez", async () => {
    expect(await passes(cooler, "honkai mouse pad cool sunday laptop")).toBe(false);
    expect(await passes(cooler, "laptop cooler rgb gaming")).toBe(true);
    expect(await passes(cooler, "laptop coolers set")).toBe(true);
    expect(await passes(cooler, "laptop cooling pads")).toBe(true);
  });

  it("kullanicinin kendi kelimesinde ek toleransi surer", async () => {
    expect(await passes(cooler, "laptop sogutucusu stand")).toBe(true);
    expect(await passes([["canta"]], "deri omuz cantasi")).toBe(true);
  });
});

/** Karar 0411: grup yalniz gercek es anlam tutar; ilgili ama ayri urun ya da genel kelime kabul edilmez. */
describe("sozluk gruplari (migration sonrasi)", () => {
  const slotOf = async (query: string) => {
    const lexicon = await loadLexicon(db);
    return buildTextSlots(query, lexicon).flat();
  };

  it.each([
    ["sutyen", ["bra"], ["boxer", "kulot", "panties"]],
    ["ipek", ["silk"], ["saten", "satin"]],
    ["perde", ["curtain"], ["blind"]],
    ["lastik", ["tire"], ["jant", "rim", "wheel"]],
    ["supurge", ["vacuum"], ["cleaner"]],
    ["ingiliz anahtari", ["wrench"], ["anahtar"]],
    ["abiye", ["evening dress"], ["gelinlik", "bridal"]],
    ["vazo", ["vase"], ["saksi", "planter"]],
    ["kapusonlu", ["hooded"], ["sweatshirt", "hoodie"]],
    ["gunes gozlugu", ["sunglasses"], ["glasses", "gozluk"]],
  ])("%s", async (query, kept, dropped) => {
    const words = await slotOf(query);
    for (const word of kept) expect(words).toContain(word);
    for (const word of dropped) expect(words).not.toContain(word);
  });
});
