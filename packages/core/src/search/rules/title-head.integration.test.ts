/**
 * `titleHead` (TS) ile `accessoryHeadExpr` (SQL) esdegerligi (karar 0225): ayni baslik iki yolda ayni
 * asil adi vermeli; yoksa metin ve anlamsal yol ayni urune farkli karar verir.
 */
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getTestDb } from "../../test-db.ts";
import { accessoryHeadExpr } from "../text-match.ts";
import { PAIR_CASES } from "./eval/cases.ts";
import { titleHead } from "./title-head.ts";

const db = getTestDb();

const EXTRA = [
  "Apple iPhone 15 + Kılıf Hediyeli",
  "iPhone 15+Kılıf",
  "D+New Laptop CPU Cooling Fan",
  "s+CPU Cooling Fan",
  "N+ New CPU GPU Cooler",
  "Well Made-CPU+ GPU Cooling Fan Set",
  "Sony WH-1000XM5 with Carrying Case",
  "Charging Station: Compatible with iPhone 15/14/13, for Apple Watch",
  "Kılıf Compatible with Apple iPhone 15 + Cam",
  "Kulaklık compatible with fast charger",
  "Samsung Galaxy A15 Kılıflı Şarjlı Paket",
  "Telefon Tutuculu Araç Kiti",
  "ÇOK AMAÇLI ŞARJ ADAPTÖRÜ",
  "İPHONE 15 KILIF",
  "Staubsaugerbeutel für Bosch – 10 Stück",
  "Yeni yıl hediyesi kupa bardak seti",
];

describe("titleHead SQL esdegerligi", () => {
  it("regresyon seti ve ek basliklar", async () => {
    const titles = [...new Set([...PAIR_CASES.map((c) => c.title), ...EXTRA])];
    const rows = await db.execute<{ t: string; head: string }>(sql`
      SELECT p.title AS t, ${accessoryHeadExpr()} AS head
      FROM unnest(${sql.param(titles)}::text[]) AS p(title)`);
    expect(rows.rows).toHaveLength(titles.length);
    for (const row of rows.rows) expect({ t: row.t, head: titleHead(row.t) }).toEqual(row);
  });
});
