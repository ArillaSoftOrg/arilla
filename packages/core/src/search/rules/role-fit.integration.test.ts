/**
 * `roleFit` (TS) ile `roleFitExpr` (SQL) esdegerligi (karar 0265): metin ve tani yolu ayni karari vermeli.
 */
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getTestDb } from "../../test-db.ts";
import { BUILTIN_RULE_SNAPSHOT as S } from "./builtin.ts";
import { planQuery } from "./plan.ts";
import { roleFit, roleFitExpr, roleFitPatterns } from "./role-fit.ts";

const db = getTestDb();

const TITLES = [
  "Lenovo IdeaPad Slim 3 Dizüstü Bilgisayar 83K20073TR +Boz Çanta",
  "HP 250 G9 15.6 inç Laptop + Snertech Çanta",
  "Monster Abra A5 Laptop Hediyeli Çanta",
  "Canaris Laptop Sırt Çantası 15.6 Inç",
  "15.6 inç Laptop Çantası + Mouse Pad Seti",
  "Laptop Sleeve Bag with Charger Pouch",
  "Laptop Cooling Pad Stand Fan For Bag Travel",
  "For Laptop Bag Organizer",
  'Asus Tuf Gaming F16 512GB SSD 16" Fhd+ 144Hz Windows 11 Pro Laptop + Elektropasaj Çanta',
  "Gaming Laptop & PER4 Çanta",
  "Laptop - Webzone Çanta",
  "Laptop Çantası - Siyah 15.6 Inç",
  "Lenovo IdeaPad 15.6 inç Dizüstü Bilgisayar",
  "LAPTOP ÇANTASI İÇİN ORGANİZER",
];

describe("roleFit SQL esdegerligi", () => {
  it.each(["laptop çantası", "laptop bag"])("sorgu '%s'", async (query) => {
    const p = roleFitPatterns(planQuery(query, S), S, { SEARCH_ROLE_FIT: "on" });
    if (!p) throw new Error("desen yok");
    const rows = await db.execute<{ t: string; fit: number }>(sql`
      SELECT p.title AS t, ${roleFitExpr(p)} AS fit
      FROM unnest(${sql.param(TITLES)}::text[]) AS p(title)`);
    expect(rows.rows).toHaveLength(TITLES.length);
    for (const row of rows.rows) {
      expect({ t: row.t, fit: roleFit(row.t, p) }).toEqual({ t: row.t, fit: Number(row.fit) });
    }
  });
});
