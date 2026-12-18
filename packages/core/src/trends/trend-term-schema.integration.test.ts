/**
 * Trend kategori/tema semasi (0149, karar 0317 asama 1): kisitlar, rol butunlugu, yetkiler, sahiplik
 * tetikleyicisi ve eski uygulama davranisi. YALNIZCA yerel, bos ve migration'lari uygulanmis gecici
 * veritabaninda kosar (uretim/paylasilan veritabanina dokunmaz); test sonunda silinir.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { useFreshDatabase, withOwnerClient } from "../test-db.ts";

const UNIQUE = "23505";
const CHECK = "23514";
const FK = "23503";
const PRIVILEGE = "42501";

let cleanup: (() => Promise<void>) | undefined;
let emptyAtStart = { terms: -1, links: -1, owners: -1 };
type IdKey = "catA" | "catB" | "catC" | "themeA" | "t1" | "t2";
const ids = {} as Record<IdKey, number>;

async function sqlState(
  client: Client,
  text: string,
  params: readonly unknown[] = [],
): Promise<string | null> {
  await client.query("SAVEPOINT probe");
  try {
    await client.query(text, [...params]);
    await client.query("RELEASE SAVEPOINT probe");
    return null;
  } catch (error) {
    await client.query("ROLLBACK TO SAVEPOINT probe");
    return (error as { code?: string }).code ?? "?";
  }
}

/** Tek islem, sonunda geri alinir. `role: app` = uygulama rolu (arilla_app), `owner` = sahip rol. */
async function inTx(role: "app" | "owner", fn: (client: Client) => Promise<void>): Promise<void> {
  const url = role === "app" ? process.env.DATABASE_URL : process.env.DATABASE_URL_OWNER;
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("BEGIN");
    await fn(client);
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    await client.end();
  }
}

const term = (kind: string, slug: string, label = "Etiket"): [string, string[]] => [
  "INSERT INTO trend_term (kind, slug, label) VALUES ($1, $2, $3) RETURNING id",
  [kind, slug, label],
];

beforeAll(async () => {
  cleanup = await useFreshDatabase(`trend_term_schema_${process.pid}`);
  await withOwnerClient(async (client) => {
    const count = async (table: string) =>
      Number((await client.query(`SELECT count(*) FROM ${table}`)).rows[0].count);
    emptyAtStart = {
      terms: await count("trend_term"),
      links: await count("trend_term_link"),
      owners: await count("trend_term_ownership"),
    };
    const insertTerm = async (key: IdKey, kind: string, slug: string) => {
      const { rows } = await client.query(...term(kind, slug));
      ids[key] = rows[0]?.id;
    };
    await insertTerm("catA", "category", "tt-cat-a");
    await insertTerm("catB", "category", "tt-cat-b");
    await insertTerm("catC", "category", "tt-cat-c");
    await insertTerm("themeA", "theme", "tt-theme-a");
    for (const key of ["t1", "t2"] as const) {
      const { rows } = await client.query(
        "INSERT INTO trend (slug, title, description, category) VALUES ($1, 'T', 'D', 'genel') RETURNING id",
        [`tt-${key}`],
      );
      ids[key] = rows[0]?.id;
    }
  });
}, 120_000);

afterAll(async () => {
  await cleanup?.();
});

describe("0149 bos baslar, eski sema degismez", () => {
  it("0149 tek basina tablolari bos birakir; tohum 0151'dedir (sahiplenme yok)", () => {
    // F1 sonrasi: 12 kategori + 2 tema tohumlu, geri doldurma ilk uygulamada calisti, hic sahiplik yok
    expect(emptyAtStart.terms).toBe(14);
    expect(emptyAtStart.owners).toBe(0);
  });

  it("0149 tekrar calistirilabilir (eklemeli, idempotent)", async () => {
    const sql = readFileSync(
      join(import.meta.dirname, "../../../db/migrations/0149_trend_terms.sql"),
      "utf8",
    );
    await withOwnerClient(async (client) => {
      await client.query(sql);
    });
  });

  it("eski uygulama: trend yazmasi/guncellemesi aynen calisir ve sahiplenme olusturmaz", async () => {
    await inTx("app", async (client) => {
      const { rows } = await client.query(
        "INSERT INTO trend (slug, title, description, category) VALUES ('tt-old', 'T', 'D', 'moda') RETURNING id",
      );
      await client.query("UPDATE trend SET category = 'ogrenci' WHERE id = $1", [rows[0]?.id]);
      const after = await client.query("SELECT category FROM trend WHERE id = $1", [rows[0]?.id]);
      expect(after.rows[0].category).toBe("ogrenci");
      expect((await client.query("SELECT count(*) FROM trend_term_ownership")).rows[0].count).toBe(
        "0",
      );
    });
  });
});

describe("trend_term kisitlari", () => {
  it("slug tum terimlerde tekil (kategori ile tema ayni slug'i alamaz)", async () => {
    await inTx("owner", async (client) => {
      expect(await sqlState(client, ...term("theme", "tt-cat-a"))).toBe(UNIQUE);
    });
  });

  it("kind yalniz category | theme (audience yok)", async () => {
    await inTx("owner", async (client) => {
      expect(await sqlState(client, ...term("audience", "tt-aud"))).toBe(CHECK);
    });
  });

  it.each(["featured", "all", "now", "seasonal", "moda", "guzellik", "genel"])(
    "ayrilmis slug reddedilir: %s (her iki kind)",
    async (slug) => {
      await inTx("owner", async (client) => {
        expect(await sqlState(client, ...term("category", slug))).toBe(CHECK);
        expect(await sqlState(client, ...term("theme", slug))).toBe(CHECK);
      });
    },
  );

  it("HTML kimlik cakismalari: kategori ogrenci/tema-*/sekme-*, tema *-baslik reddedilir", async () => {
    await inTx("owner", async (client) => {
      for (const slug of ["ogrenci", "tema-x", "sekme-x"]) {
        expect(await sqlState(client, ...term("category", slug))).toBe(CHECK);
      }
      expect(await sqlState(client, ...term("theme", "x-baslik"))).toBe(CHECK);
    });
  });

  it("izinli ornekler: tema ogrenci/sezonluk, kategori ev-yasam/x-baslik", async () => {
    await inTx("owner", async (client) => {
      // 0151 bu slug'lari tohumladi: ayni slug ikinci kez eklenemez (tekil)
      expect(await sqlState(client, ...term("theme", "ogrenci"))).toBe("23505");
      expect(await sqlState(client, ...term("theme", "sezonluk"))).toBe("23505");
      expect(await sqlState(client, ...term("category", "ev-yasam"))).toBe("23505");
      expect(await sqlState(client, ...term("category", "x-baslik"))).toBeNull();
      expect(await sqlState(client, ...term("theme", "tema-x"))).toBeNull();
    });
  });

  it("slug sekli, etiket ve sira dogrulanir", async () => {
    await inTx("owner", async (client) => {
      for (const slug of ["Buyuk", "bos luk", "-a", "a-", "a--b", "x".repeat(61)]) {
        expect(await sqlState(client, ...term("category", slug))).toBe(CHECK);
      }
      expect(await sqlState(client, ...term("category", "ok-1", ""))).toBe(CHECK);
      expect(await sqlState(client, ...term("category", "ok-2", " a"))).toBe(CHECK);
      expect(await sqlState(client, ...term("category", "ok-3", "x".repeat(61)))).toBe(CHECK);
      expect(
        await sqlState(
          client,
          "INSERT INTO trend_term (kind, slug, label, sort_order) VALUES ('category', 'ok-4', 'E', -1)",
        ),
      ).toBe(CHECK);
    });
  });
});

describe("trend_term_link rol butunlugu", () => {
  const link = (trend: IdKey, termKey: IdKey, kind: string, role: string): [string, unknown[]] => [
    "INSERT INTO trend_term_link (trend_id, term_id, kind, role) VALUES ($1, $2, $3, $4)",
    [ids[trend], ids[termKey], kind, role],
  ];

  it("rol-kind uyumu: kategori+member ve tema+primary/secondary reddedilir", async () => {
    await inTx("owner", async (client) => {
      expect(await sqlState(client, ...link("t1", "catA", "category", "member"))).toBe(CHECK);
      expect(await sqlState(client, ...link("t1", "themeA", "theme", "primary"))).toBe(CHECK);
      expect(await sqlState(client, ...link("t1", "themeA", "theme", "secondary"))).toBe(CHECK);
    });
  });

  it("kind terimle tutarsizsa bilesik FK reddeder", async () => {
    await inTx("owner", async (client) => {
      expect(await sqlState(client, ...link("t1", "catA", "theme", "member"))).toBe(FK);
      expect(await sqlState(client, ...link("t1", "themeA", "category", "primary"))).toBe(FK);
    });
  });

  it("en cok bir ana kategori; ikincil ve tema coklu; ayni terim iki kez eklenemez", async () => {
    await inTx("owner", async (client) => {
      expect(await sqlState(client, ...link("t1", "catA", "category", "primary"))).toBeNull();
      expect(await sqlState(client, ...link("t1", "catB", "category", "primary"))).toBe(UNIQUE);
      expect(await sqlState(client, ...link("t1", "catB", "category", "secondary"))).toBeNull();
      expect(await sqlState(client, ...link("t1", "catC", "category", "secondary"))).toBeNull();
      expect(await sqlState(client, ...link("t1", "themeA", "theme", "member"))).toBeNull();
      expect(await sqlState(client, ...link("t1", "catA", "category", "secondary"))).toBe(UNIQUE);
      // baska koleksiyonun ana kategorisi etkilenmez
      expect(await sqlState(client, ...link("t2", "catB", "category", "primary"))).toBeNull();
    });
  });

  it("kaynak degeri dogrulanir", async () => {
    await inTx("owner", async (client) => {
      expect(
        await sqlState(
          client,
          "INSERT INTO trend_term_link (trend_id, term_id, kind, role, source) VALUES ($1, $2, 'category', 'primary', 'bilinmeyen')",
          [ids.t1, ids.catA],
        ),
      ).toBe(CHECK);
    });
  });

  it("baglu terim silinemez (RESTRICT); koleksiyon silinince iliskiler gider", async () => {
    await inTx("owner", async (client) => {
      await client.query(...link("t1", "catA", "category", "primary"));
      expect(await sqlState(client, "DELETE FROM trend_term WHERE id = $1", [ids.catA])).toBe(FK);
      await client.query("DELETE FROM trend WHERE id = $1", [ids.t1]);
      const left = await client.query("SELECT count(*) FROM trend_term_link WHERE trend_id = $1", [
        ids.t1,
      ]);
      expect(left.rows[0].count).toBe("0");
      // terim artik bagli degil: sahip rol silebilir
      expect(await sqlState(client, "DELETE FROM trend_term WHERE id = $1", [ids.catA])).toBeNull();
    });
  });
});

describe("trend_classification: ana yok + ikincil var ile kategorisiz ayrimi", () => {
  it("uc durum ve sayimlar", async () => {
    await inTx("owner", async (client) => {
      const state = async (trend: IdKey) =>
        (await client.query("SELECT * FROM trend_classification WHERE trend_id = $1", [ids[trend]]))
          .rows[0];

      expect(await state("t1")).toMatchObject({
        category_state: "uncategorized",
        secondary_count: 0,
        theme_count: 0,
        editor_owned: false,
      });

      await client.query(
        "INSERT INTO trend_term_link (trend_id, term_id, kind, role) VALUES ($1, $2, 'category', 'secondary'), ($1, $3, 'theme', 'member')",
        [ids.t1, ids.catB, ids.themeA],
      );
      expect(await state("t1")).toMatchObject({
        category_state: "secondary_only",
        secondary_count: 1,
        theme_count: 1,
      });

      await client.query(
        "INSERT INTO trend_term_link (trend_id, term_id, kind, role) VALUES ($1, $2, 'category', 'primary')",
        [ids.t1, ids.catA],
      );
      expect(await state("t1")).toMatchObject({ category_state: "primary", secondary_count: 1 });
      // yalniz tema uyeligi kategorisizdir
      await client.query(
        "INSERT INTO trend_term_link (trend_id, term_id, kind, role) VALUES ($1, $2, 'theme', 'member')",
        [ids.t2, ids.themeA],
      );
      expect(await state("t2")).toMatchObject({ category_state: "uncategorized", theme_count: 1 });
    });
  });
});

describe("sahiplik tetikleyicisi (editor degisikligi kalici)", () => {
  it("uygulama rolunun ekleme/guncelleme/silmesi koleksiyonu sahiplenir; sahip rol sahiplenmez", async () => {
    await inTx("owner", async (client) => {
      await client.query(
        "INSERT INTO trend_term_link (trend_id, term_id, kind, role, source) VALUES ($1, $2, 'category', 'primary', 'migration')",
        [ids.t1, ids.catA],
      );
      expect((await client.query("SELECT count(*) FROM trend_term_ownership")).rows[0].count).toBe(
        "0",
      );
    });

    await inTx("app", async (client) => {
      const owned = async (trend: IdKey) =>
        (
          await client.query("SELECT count(*) FROM trend_term_ownership WHERE trend_id = $1", [
            ids[trend],
          ])
        ).rows[0].count;
      expect(await owned("t1")).toBe("0");
      await client.query(
        "INSERT INTO trend_term_link (trend_id, term_id, kind, role) VALUES ($1, $2, 'category', 'secondary')",
        [ids.t1, ids.catB],
      );
      expect(await owned("t1")).toBe("1");

      // guncelleme ve silme de sahiplenir; yinelenen yazma hata vermez
      await client.query("UPDATE trend_term_link SET sort_order = 2 WHERE trend_id = $1", [ids.t1]);
      expect(await owned("t2")).toBe("0");
      await client.query(
        "INSERT INTO trend_term_link (trend_id, term_id, kind, role) VALUES ($1, $2, 'category', 'secondary')",
        [ids.t2, ids.catB],
      );
      await client.query("DELETE FROM trend_term_link WHERE trend_id = $1", [ids.t2]);
      expect(await owned("t2")).toBe("1");
      expect(
        (await client.query("SELECT count(*) FROM trend_term_link WHERE trend_id = $1", [ids.t2]))
          .rows[0].count,
      ).toBe("0");
    });
  });

  it("koleksiyon silinirken (CASCADE) tetikleyici hata vermez ve sahiplik kalmaz", async () => {
    await inTx("app", async (client) => {
      const { rows } = await client.query(
        "INSERT INTO trend (slug, title, description, category) VALUES ('tt-gone', 'T', 'D', 'genel') RETURNING id",
      );
      await client.query(
        "INSERT INTO trend_term_link (trend_id, term_id, kind, role) VALUES ($1, $2, 'category', 'primary')",
        [rows[0]?.id, ids.catC],
      );
      await client.query("DELETE FROM trend WHERE id = $1", [rows[0]?.id]);
      const left = await client.query(
        "SELECT (SELECT count(*) FROM trend_term_link WHERE trend_id = $1) AS links, (SELECT count(*) FROM trend_term_ownership WHERE trend_id = $1) AS owners",
        [rows[0]?.id],
      );
      expect(left.rows[0]).toEqual({ links: "0", owners: "0" });
    });
  });
});

describe("uygulama rolu yetkileri (arilla_app)", () => {
  it("trend_term: ekler, etiket/sira/gorunurluk gunceller; slug/kind guncelleyemez, silemez", async () => {
    await inTx("app", async (client) => {
      const { rows } = await client.query(...term("category", "tt-app-new"));
      const id = rows[0]?.id;
      expect(
        await sqlState(
          client,
          "UPDATE trend_term SET label = 'Yeni', sort_order = 3, is_visible = FALSE, updated_at = now() WHERE id = $1",
          [id],
        ),
      ).toBeNull();
      expect(
        await sqlState(client, "UPDATE trend_term SET slug = 'baska' WHERE id = $1", [id]),
      ).toBe(PRIVILEGE);
      expect(
        await sqlState(client, "UPDATE trend_term SET kind = 'theme' WHERE id = $1", [id]),
      ).toBe(PRIVILEGE);
      expect(await sqlState(client, "DELETE FROM trend_term WHERE id = $1", [id])).toBe(PRIVILEGE);
    });
  });

  it("trend_term_link: role/sort_order/source guncellenir, silinir; tasima (trend/term/kind) engellenir", async () => {
    await inTx("app", async (client) => {
      await client.query(
        "INSERT INTO trend_term_link (trend_id, term_id, kind, role) VALUES ($1, $2, 'category', 'secondary')",
        [ids.t1, ids.catB],
      );
      expect(
        await sqlState(
          client,
          "UPDATE trend_term_link SET role = 'primary', sort_order = 1, source = 'editor' WHERE trend_id = $1",
          [ids.t1],
        ),
      ).toBeNull();
      for (const column of ["trend_id", "term_id", "kind"]) {
        expect(
          await sqlState(client, `UPDATE trend_term_link SET ${column} = ${column} WHERE false`),
        ).toBe(PRIVILEGE);
      }
      expect(
        await sqlState(client, "DELETE FROM trend_term_link WHERE trend_id = $1", [ids.t1]),
      ).toBeNull();
    });
  });

  it("trend_term_ownership: okunur ve eklenir; guncellenemez/silinemez; TRUNCATE yok", async () => {
    await inTx("app", async (client) => {
      expect(
        await sqlState(client, "INSERT INTO trend_term_ownership (trend_id) VALUES ($1)", [ids.t1]),
      ).toBeNull();
      expect(
        await sqlState(client, "UPDATE trend_term_ownership SET owned_at = now() WHERE false"),
      ).toBe(PRIVILEGE);
      expect(await sqlState(client, "DELETE FROM trend_term_ownership WHERE false")).toBe(
        PRIVILEGE,
      );
      expect(await sqlState(client, "TRUNCATE trend_term_ownership")).toBe(PRIVILEGE);
      expect(await sqlState(client, "TRUNCATE trend_term")).toBe(PRIVILEGE);
      expect(await sqlState(client, "TRUNCATE trend_term_link")).toBe(PRIVILEGE);
    });
  });

  it("trend_classification yalniz okunur", async () => {
    await inTx("app", async (client) => {
      expect(await sqlState(client, "SELECT * FROM trend_classification LIMIT 1")).toBeNull();
      // Gorunum guncellenemez oldugundan DELETE 42501'den once 55000 verir; yetki dogrudan sorgulanir.
      const { rows } = await client.query(
        `SELECT p AS priv, has_table_privilege('arilla_app', 'trend_classification', p) AS granted
           FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) AS p`,
      );
      expect(Object.fromEntries(rows.map((r) => [r.priv, r.granted]))).toEqual({
        SELECT: true,
        INSERT: false,
        UPDATE: false,
        DELETE: false,
        TRUNCATE: false,
      });
    });
  });
});
