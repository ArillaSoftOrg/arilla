/**
 * Slot arama tablosu: marka eslesmesi "kucuk marka" isaretini tasir (aday dali bunu indeks seciminde
 * kullanir). Sinir `SMALL_BRAND_ROWS`; ustundeki marka isaretsiz kalir.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { resolveSlotLookups, SMALL_BRAND_ROWS } from "./text-match.ts";

const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
const SMALL = "Zorquplex";
const BIG = "Wyntavrix";
const ids: number[] = [];

describe("resolveSlotLookups: kucuk marka isareti", () => {
  beforeAll(async () => {
    await withOwnerClient(async (client) => {
      for (const [name, rows] of [
        [SMALL, 3],
        [BIG, SMALL_BRAND_ROWS + 5],
      ] as const) {
        const b = await client.query(
          "INSERT INTO brand (slug, name, name_norm) VALUES ($1, $2, $3) RETURNING id",
          [`${name.toLowerCase()}`, name, name.toLowerCase()],
        );
        const id = Number(b.rows[0].id);
        ids.push(id);
        await client.query(
          `INSERT INTO product (slug, title, brand_id, offer_count)
           SELECT $1 || '-' || g, $2 || ' urun ' || g, $3, 1 FROM generate_series(1, $4::int) g`,
          [`sl-${name.toLowerCase()}`, name, id, rows],
        );
      }
    });
  });

  afterAll(async () => {
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM product WHERE brand_id = ANY($1)", [ids]);
      await client.query("DELETE FROM brand WHERE id = ANY($1)", [ids]);
    });
  });

  it("yalniz kucuk marka eslesirse isaretlenir, buyuk marka isareti kaldirir", async () => {
    const db = getTestDb();
    const [small] = await resolveSlotLookups(db, [[SMALL.toLowerCase()]]);
    expect(small?.brandIds.length).toBeGreaterThan(0);
    expect(small?.smallBrands).toBe(true);
    const [big] = await resolveSlotLookups(db, [[BIG.toLowerCase()]]);
    expect(big?.brandIds.length).toBeGreaterThan(0);
    expect(big?.smallBrands).not.toBe(true);
    const [none] = await resolveSlotLookups(db, [["zzzqqqxxnomatch"]]);
    expect(none?.smallBrands).not.toBe(true);
  });
});
