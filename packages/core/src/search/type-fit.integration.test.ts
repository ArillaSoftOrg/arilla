/**
 * Karar 0350: `typeFitSql` ile `typeFit` ayni karari vermeli. SQL'in elediginin tamami JS'te `wrong`,
 * SQL'in one koydugu her sey JS'te en azindan elenebilir/uygun olmali; aksi halde toplam ve sayfa kayar.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getTestDb } from "../test-db.ts";
import { buildTaxonomy, typeFit, typeFitSql, typeProfile } from "./type-fit.ts";

const taxonomy = buildTaxonomy(
  [
    { path: "moda", name: "Moda" },
    { path: "moda/kaban", name: "Kaban & Mont" },
    { path: "moda/elbise", name: "Elbise" },
    { path: "hobi", name: "Hobi" },
    { path: "hobi/kumas", name: "Kumaş" },
    { path: "oyuncak", name: "Oyuncak" },
    { path: "ev", name: "Ev" },
    { path: "ev/raf", name: "Raf" },
  ],
  [
    { kind: "synonym", surface: "kaban", normalized: "ceket", weight: 1 },
    { kind: "synonym", surface: "coat", normalized: "ceket", weight: 1 },
    { kind: "synonym", surface: "elbise", normalized: "elbise", weight: 1 },
    { kind: "synonym", surface: "dress", normalized: "elbise", weight: 1 },
    { kind: "synonym", surface: "kumaş", normalized: "kumas", weight: 1 },
    { kind: "synonym", surface: "fabric", normalized: "kumas", weight: 1 },
  ],
);

const TITLES = [
  "Kadın Gri Kabanı",
  "Women Wool Coats",
  "Tweed Fabric For Coat",
  "Fabric for Women Winter Coat",
  "Kaban için Askı",
  "Bag with Coat",
  "Dress-up Cotton Doll",
  "Dress Up Doll",
  "Coat-Dress",
  "Yün Kumaş",
  "Şık ÜRÜN (40%) {a}",
];
const PATHS = [null, "moda", "moda/kaban", "moda/elbise", "hobi/kumas", "oyuncak"];

describe("typeFitSql", () => {
  let db: Database;
  beforeAll(() => {
    db = getTestDb();
  });

  it.each(["gri kaban", "pamuk elbise", "yün kumaş", "ahşap raf"])(
    "JS karariyla celismez: %s",
    async (text) => {
      const profile = typeProfile({ text }, taxonomy);
      if (!profile) throw new Error("tur yok");
      const { drop, rank } = typeFitSql(profile, sql`v.title`, sql`v.path`);
      const rows = await db.execute<{
        title: string;
        path: string | null;
        drop: boolean;
        rank: number;
      }>(
        sql`SELECT v.title, v.path, ${drop} AS drop, ${rank} AS rank
            FROM (VALUES ${sql.join(
              TITLES.flatMap((t) => PATHS.map((p) => sql`(${t}::text, ${p}::text)`)),
              sql`, `,
            )}) AS v(title, path)`,
      );
      expect(rows.rows).toHaveLength(TITLES.length * PATHS.length);
      for (const row of rows.rows) {
        const fit = typeFit(profile, row.title, row.path, taxonomy);
        const at = `${row.title} @ ${row.path} -> ${fit}`;
        if (row.drop) expect(fit, at).toBe("wrong");
        // "Fabric for ... Coat" kalibi SQL'de kategori agaci olmadan sona iner; digerlerinde uygun = 0.
        if (fit === "fit" && !/ for /i.test(row.title)) expect(Number(row.rank), at).toBe(0);
      }
    },
  );
});
