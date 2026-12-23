/**
 * Trend kategori/tema F1 (0150 senkronizasyon + 0151 tohum/geri doldurma, karar 0317): yalnizca yerel,
 * bos ve migration'lari uygulanmis gecici veritabaninda; test sonunda silinir. Uretim ve paylasilan
 * veritabanina dokunulmaz. Aşama 1 (0149) kisit/yetki testleri `trend-term-schema.integration.test.ts`'dedir.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { useFreshDatabase } from "../test-db.ts";

const CHECK = "23514";
const FK = "23503";
const PRIVILEGE = "42501";

let cleanup: (() => Promise<void>) | undefined;
const seedSql = readFileSync(
  join(import.meta.dirname, "../../../db/migrations/0151_trend_term_seed_backfill.sql"),
  "utf8",
);

type Role = "app" | "owner";
async function connect(role: Role): Promise<Client> {
  const client = new Client({
    connectionString: role === "app" ? process.env.DATABASE_URL : process.env.DATABASE_URL_OWNER,
  });
  await client.connect();
  return client;
}
async function withClient<T>(role: Role, fn: (client: Client) => Promise<T>): Promise<T> {
  const client = await connect(role);
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}
/** Tek islem; sonunda GERI ALINIR. */
async function inTx(role: Role, fn: (client: Client) => Promise<void>): Promise<void> {
  await withClient(role, async (client) => {
    await client.query("BEGIN");
    try {
      await fn(client);
    } finally {
      await client.query("ROLLBACK").catch(() => {});
    }
  });
}
async function sqlState(
  client: Client,
  text: string,
  params: unknown[] = [],
): Promise<string | null> {
  await client.query("SAVEPOINT probe");
  try {
    await client.query(text, params);
    await client.query("RELEASE SAVEPOINT probe");
    return null;
  } catch (error) {
    await client.query("ROLLBACK TO SAVEPOINT probe");
    return (error as { code?: string }).code ?? "?";
  }
}

interface LinkRow {
  slug: string;
  kind: string;
  role: string;
  source: string;
}
async function linksOf(client: Client, trendId: number): Promise<LinkRow[]> {
  const { rows } = await client.query<LinkRow>(
    `SELECT t.slug, l.kind, l.role, l.source
       FROM trend_term_link l JOIN trend_term t ON t.id = l.term_id
      WHERE l.trend_id = $1 ORDER BY t.slug`,
    [trendId],
  );
  return rows;
}
const brief = (rows: LinkRow[]) => rows.map((r) => `${r.role}:${r.slug}`);
async function owned(client: Client, trendId: number): Promise<boolean> {
  const { rows } = await client.query("SELECT 1 FROM trend_term_ownership WHERE trend_id = $1", [
    trendId,
  ]);
  return rows.length > 0;
}
let seq = 0;
async function mkTrend(category: string, trendType = "evergreen"): Promise<number> {
  seq += 1;
  return withClient("owner", async (client) => {
    const { rows } = await client.query(
      "INSERT INTO trend (slug, title, description, category, trend_type) VALUES ($1, 'T', 'D', $2, $3) RETURNING id",
      [`f1-${process.pid}-${seq}`, category, trendType],
    );
    return rows[0].id as number;
  });
}
async function termId(client: Client, slug: string): Promise<number> {
  const { rows } = await client.query("SELECT id FROM trend_term WHERE slug = $1", [slug]);
  return rows[0].id as number;
}
async function editorLink(
  client: Client,
  trendId: number,
  slug: string,
  kind: string,
  role: string,
) {
  await client.query(
    "INSERT INTO trend_term_link (trend_id, term_id, kind, role) VALUES ($1, $2, $3, $4)",
    [trendId, await termId(client, slug), kind, role],
  );
}
async function pending<T>(promise: Promise<T>, ms = 300): Promise<boolean> {
  const marker = Symbol("pending");
  const winner = await Promise.race([
    promise.then(() => "done"),
    new Promise((resolve) => setTimeout(() => resolve(marker), ms)),
  ]);
  return winner === marker;
}

beforeAll(async () => {
  cleanup = await useFreshDatabase(`trend_term_sync_${process.pid}`);
}, 120_000);
afterAll(async () => {
  await cleanup?.();
});

const CATEGORY_SEED = [
  ["moda-aksesuar", "Moda & Aksesuar"],
  ["teknoloji-elektronik", "Teknoloji & Elektronik"],
  ["ev-yasam", "Ev & Yaşam"],
  ["guzellik-kisisel-bakim", "Güzellik & Kişisel Bakım"],
  ["spor-outdoor", "Spor & Outdoor"],
  ["hobi-eglence", "Hobi & Eğlence"],
  ["kitap-kirtasiye", "Kitap & Kırtasiye"],
  ["anne-bebek-cocuk", "Anne, Bebek & Çocuk"],
  ["otomobil-motosiklet", "Otomobil & Motosiklet"],
  ["evcil-hayvan", "Evcil Hayvan"],
  ["yapi-market-bahce", "Yapı Market & Bahçe"],
  ["supermarket-gida", "Süpermarket & Gıda"],
] as const;

describe("tohum (0151)", () => {
  it("12 kategori belirlenen sira ve sabit slug ile; 2 tema; hepsi gorunur", async () => {
    await withClient("owner", async (client) => {
      const cats = await client.query(
        "SELECT slug, label, sort_order, is_visible FROM trend_term WHERE kind = 'category' ORDER BY sort_order, id",
      );
      expect(cats.rows.map((r) => [r.slug, r.label])).toEqual(CATEGORY_SEED.map((c) => [...c]));
      expect(cats.rows.map((r) => r.sort_order)).toEqual(CATEGORY_SEED.map((_, i) => (i + 1) * 10));
      const themes = await client.query(
        "SELECT slug, label, sort_order FROM trend_term WHERE kind = 'theme' ORDER BY sort_order",
      );
      expect(themes.rows).toEqual([
        { slug: "sezonluk", label: "Sezonluk", sort_order: 10 },
        { slug: "ogrenci", label: "Öğrencilere Özel", sort_order: 20 },
      ]);
      const hidden = await client.query("SELECT count(*) FROM trend_term WHERE NOT is_visible");
      expect(hidden.rows[0].count).toBe("0");
    });
  });
});

describe("geri doldurma (0151): deterministik, belirsiz atama yok", () => {
  it("her koleksiyon eski kategori/tur degerinden turetilen iliskilere sahip; baska hicbir sey yok", async () => {
    await withClient("owner", async (client) => {
      const trends = await client.query(
        "SELECT id, category, trend_type FROM trend WHERE slug NOT LIKE 'f1-%' ORDER BY id",
      );
      expect(trends.rows.length).toBeGreaterThan(0);
      const primaryBySlug: Record<string, string> = {
        moda: "moda-aksesuar",
        guzellik: "guzellik-kisisel-bakim",
        "ev-yasam": "ev-yasam",
      };
      for (const trend of trends.rows) {
        const expected: string[] = [];
        const primary = primaryBySlug[trend.category as string];
        if (primary) expected.push(`primary:${primary}`);
        if (trend.category === "ogrenci") expected.push("member:ogrenci");
        if (trend.trend_type !== "evergreen") expected.push("member:sezonluk");
        const rows = await linksOf(client, trend.id);
        expect(brief(rows).sort()).toEqual(expected.sort());
        expect(rows.every((r) => r.source === "migration")).toBe(true);
      }
      const secondary = await client.query(
        "SELECT count(*) FROM trend_term_link WHERE role = 'secondary'",
      );
      expect(secondary.rows[0].count).toBe("0");
      expect((await client.query("SELECT count(*) FROM trend_term_ownership")).rows[0].count).toBe(
        "0",
      );
      // yalniz 3 eslenen kategori kullanilir; diger 9 kategoriye hicbir koleksiyon atanmadi
      const used = await client.query(
        "SELECT DISTINCT t.slug FROM trend_term_link l JOIN trend_term t ON t.id = l.term_id WHERE l.kind = 'category' ORDER BY 1",
      );
      expect(used.rows.map((r) => r.slug)).toEqual([
        "ev-yasam",
        "guzellik-kisisel-bakim",
        "moda-aksesuar",
      ]);
    });
  });

  it("ogrenci tema uyesi ama kategorisiz; genel kategorisiz; siniflandirma gorunumu tutarli", async () => {
    await withClient("owner", async (client) => {
      const { rows } = await client.query(`
        SELECT t.category, c.category_state, count(*)::int AS n
          FROM trend t JOIN trend_classification c ON c.trend_id = t.id
         WHERE t.slug NOT LIKE 'f1-%' GROUP BY 1, 2 ORDER BY 1, 2`);
      const byCategory = (cat: string) => rows.filter((r) => r.category === cat);
      for (const cat of ["ogrenci", "genel"]) {
        expect(byCategory(cat).every((r) => r.category_state === "uncategorized")).toBe(true);
      }
      for (const cat of ["moda", "guzellik", "ev-yasam"]) {
        expect(byCategory(cat).every((r) => r.category_state === "primary")).toBe(true);
      }
      expect(rows.some((r) => r.category_state === "secondary_only")).toBe(false);
    });
  });

  it("yeniden calistirma: koleksiyon/iliski sayisi ve icerik degismez, tekrar olusmaz", async () => {
    await withClient("owner", async (client) => {
      const snapshot = async () =>
        (
          await client.query(
            "SELECT (SELECT count(*) FROM trend) AS trends, (SELECT count(*) FROM trend_term) AS terms, (SELECT count(*) FROM trend_term_link) AS links, (SELECT md5(string_agg(trend_id || ':' || term_id || ':' || role || ':' || source, ',' ORDER BY trend_id, term_id)) FROM trend_term_link) AS digest",
          )
        ).rows[0];
      const before = await snapshot();
      await client.query(seedSql);
      await client.query(seedSql);
      expect(await snapshot()).toEqual(before);
    });
  });
});

describe("yeniden calistirma editor degisikliklerini korur", () => {
  it("silinen iliski geri gelmez; eklenen kalir; gizleme/etiket/siralama ezilmez; yinelenen terim olusmaz", async () => {
    const a = await mkTrend("moda");
    const b = await mkTrend("guzellik");
    const c = await mkTrend("ogrenci");
    const termsBefore = await withClient("owner", async (client) =>
      Number((await client.query("SELECT count(*) FROM trend_term")).rows[0].count),
    );

    await withClient("app", async (client) => {
      // A: editor ana kategoriyi kaldirir (sahiplenir); B: ikincil ekler; terimleri duzenler
      await client.query("DELETE FROM trend_term_link WHERE trend_id = $1 AND role = 'primary'", [
        a,
      ]);
      await editorLink(client, b, "teknoloji-elektronik", "category", "secondary");
      await client.query("UPDATE trend_term SET is_visible = FALSE WHERE slug = 'ev-yasam'");
      await client.query(
        "UPDATE trend_term SET label = 'Moda (duzenlendi)' WHERE slug = 'moda-aksesuar'",
      );
      await client.query("UPDATE trend_term SET sort_order = 55 WHERE slug = 'spor-outdoor'");
    });
    expect(await withClient("owner", (client) => owned(client, a))).toBe(true);
    expect(await withClient("owner", (client) => owned(client, c))).toBe(false);

    await withClient("owner", async (client) => {
      await client.query(seedSql); // tohum + geri doldurma yeniden
    });

    await withClient("owner", async (client) => {
      expect(brief(await linksOf(client, a))).toEqual([]); // geri gelmedi
      expect(brief(await linksOf(client, b)).sort()).toEqual([
        "primary:guzellik-kisisel-bakim",
        "secondary:teknoloji-elektronik",
      ]);
      expect(brief(await linksOf(client, c))).toEqual(["member:ogrenci"]); // dokunulmamis koleksiyon ayni
      const terms = await client.query(
        "SELECT slug, label, sort_order, is_visible FROM trend_term WHERE slug IN ('ev-yasam','moda-aksesuar','spor-outdoor') ORDER BY slug",
      );
      expect(terms.rows).toEqual([
        { slug: "ev-yasam", label: "Ev & Yaşam", sort_order: 30, is_visible: false },
        { slug: "moda-aksesuar", label: "Moda (duzenlendi)", sort_order: 10, is_visible: true },
        { slug: "spor-outdoor", label: "Spor & Outdoor", sort_order: 55, is_visible: true },
      ]);
      expect((await client.query("SELECT count(*) FROM trend_term")).rows[0].count).toBe(
        String(termsBefore),
      );
    });
  });
});

describe("eski yazma senkronizasyonu (0150)", () => {
  it("ekleme ve guncelleme iliskilere yansir; kaynak legacy_sync; sahiplenme uretilmez", async () => {
    await inTx("app", async (client) => {
      const { rows } = await client.query(
        "INSERT INTO trend (slug, title, description, category) VALUES ('f1-sync-a', 'T', 'D', 'moda') RETURNING id",
      );
      const id = rows[0].id as number;
      let links = await linksOf(client, id);
      expect(brief(links)).toEqual(["primary:moda-aksesuar"]);
      expect(links[0]?.source).toBe("legacy_sync");

      await client.query("UPDATE trend SET category = 'guzellik' WHERE id = $1", [id]);
      expect(brief(await linksOf(client, id))).toEqual(["primary:guzellik-kisisel-bakim"]);

      await client.query("UPDATE trend SET category = 'ogrenci' WHERE id = $1", [id]);
      expect(brief(await linksOf(client, id))).toEqual(["member:ogrenci"]);

      await client.query("UPDATE trend SET category = 'genel' WHERE id = $1", [id]);
      expect(brief(await linksOf(client, id))).toEqual([]);

      await client.query(
        "UPDATE trend SET category = 'ev-yasam', trend_type = 'seasonal' WHERE id = $1",
        [id],
      );
      expect(brief(await linksOf(client, id)).sort()).toEqual([
        "member:sezonluk",
        "primary:ev-yasam",
      ]);
      await client.query("UPDATE trend SET trend_type = 'campaign' WHERE id = $1", [id]);
      expect(brief(await linksOf(client, id)).sort()).toEqual([
        "member:sezonluk",
        "primary:ev-yasam",
      ]);
      await client.query("UPDATE trend SET trend_type = 'evergreen' WHERE id = $1", [id]);
      links = await linksOf(client, id);
      expect(brief(links)).toEqual(["primary:ev-yasam"]);

      // sahiplenme yok; sinif gorunumu editor_owned = false
      expect(await owned(client, id)).toBe(false);
      const view = await client.query(
        "SELECT editor_owned, category_state FROM trend_classification WHERE trend_id = $1",
        [id],
      );
      expect(view.rows[0]).toEqual({ editor_owned: false, category_state: "primary" });
    });
  });

  it("baska kolon guncellemesi iliskilere dokunmaz", async () => {
    const id = await mkTrend("moda", "seasonal");
    await withClient("app", async (client) => {
      const before = await client.query(
        "SELECT term_id, created_at FROM trend_term_link WHERE trend_id = $1 ORDER BY term_id",
        [id],
      );
      await client.query("UPDATE trend SET title = 'Yeni baslik', featured = TRUE WHERE id = $1", [
        id,
      ]);
      await client.query("UPDATE trend SET category = 'moda' WHERE id = $1", [id]); // ayni deger
      const after = await client.query(
        "SELECT term_id, created_at FROM trend_term_link WHERE trend_id = $1 ORDER BY term_id",
        [id],
      );
      expect(after.rows).toEqual(before.rows);
    });
  });

  it("islem geri alinirsa iliskiler de geri alinir (atomik)", async () => {
    const id = await mkTrend("moda");
    await inTx("app", async (client) => {
      await client.query("UPDATE trend SET category = 'ogrenci' WHERE id = $1", [id]);
      expect(brief(await linksOf(client, id))).toEqual(["member:ogrenci"]);
    });
    await withClient("owner", async (client) => {
      expect(brief(await linksOf(client, id))).toEqual(["primary:moda-aksesuar"]);
    });
    // CHECK ihlali eski yazmayi ve yansimayi birlikte dusurur
    await inTx("app", async (client) => {
      expect(
        await sqlState(client, "UPDATE trend SET category = 'bilinmeyen' WHERE id = $1", [id]),
      ).toBe(CHECK);
      expect(brief(await linksOf(client, id))).toEqual(["primary:moda-aksesuar"]);
    });
  });

  it("sahiplenilmis koleksiyona dokunmaz; editorun sildigi iliski geri gelmez", async () => {
    const id = await mkTrend("moda");
    await withClient("app", async (client) => {
      await editorLink(client, id, "hobi-eglence", "category", "secondary"); // sahiplenir
      await client.query("DELETE FROM trend_term_link WHERE trend_id = $1 AND role = 'primary'", [
        id,
      ]);
      await client.query(
        "UPDATE trend SET category = 'guzellik', trend_type = 'seasonal' WHERE id = $1",
        [id],
      );
      await client.query(
        "UPDATE trend SET category = 'moda', trend_type = 'evergreen' WHERE id = $1",
        [id],
      );
    });
    await withClient("owner", async (client) => {
      expect(brief(await linksOf(client, id))).toEqual(["secondary:hobi-eglence"]);
      expect(await owned(client, id)).toBe(true);
    });
  });

  it("sahiplenilmemis koleksiyondaki editor satirina dokunmaz; ana kategori cakismasi hata vermez", async () => {
    const id = await mkTrend("guzellik");
    await withClient("owner", async (client) => {
      // sahip rolle (sahiplenme uretmez) elle eklenen editor ana kategorisi ve ikincili
      await client.query("DELETE FROM trend_term_link WHERE trend_id = $1", [id]);
      await client.query(
        "INSERT INTO trend_term_link (trend_id, term_id, kind, role, source) VALUES ($1, $2, 'category', 'primary', 'editor'), ($1, $3, 'category', 'secondary', 'editor')",
        [id, await termId(client, "moda-aksesuar"), await termId(client, "hobi-eglence")],
      );
    });
    await withClient("app", async (client) => {
      await client.query("UPDATE trend SET category = 'ev-yasam' WHERE id = $1", [id]);
    });
    await withClient("owner", async (client) => {
      const links = await linksOf(client, id);
      expect(brief(links).sort()).toEqual(["primary:moda-aksesuar", "secondary:hobi-eglence"]);
      expect(links.every((l) => l.source === "editor")).toBe(true);
      expect(await owned(client, id)).toBe(false); // senkronizasyon sahiplenme uretmedi
    });
  });
});

describe("eszamanlilik", () => {
  it("ayni koleksiyona iki eski yazma siralanir; son yazmanin degeri iliskilerde", async () => {
    const id = await mkTrend("moda");
    const a = await connect("app");
    const b = await connect("app");
    try {
      await a.query("BEGIN");
      await a.query("UPDATE trend SET category = 'ev-yasam' WHERE id = $1", [id]);
      await b.query("BEGIN");
      const second = b.query("UPDATE trend SET category = 'guzellik' WHERE id = $1", [id]);
      expect(await pending(second)).toBe(true); // satir kilidinde bekler
      await a.query("COMMIT");
      await second;
      await b.query("COMMIT");
    } finally {
      await a.end();
      await b.end();
    }
    await withClient("owner", async (client) => {
      expect(brief(await linksOf(client, id))).toEqual(["primary:guzellik-kisisel-bakim"]);
    });
  });

  it("editor devri eski yazmanin ardindan siralanir; sonraki eski yazma silinen iliskiyi geri getirmez", async () => {
    const id = await mkTrend("moda");
    const legacy = await connect("app");
    const editor = await connect("app");
    try {
      await legacy.query("BEGIN");
      await legacy.query("UPDATE trend SET category = 'ogrenci' WHERE id = $1", [id]);
      await editor.query("BEGIN");
      // yeni yazma yolu once trend satirini kilitler (0317 sozlesmesi)
      const lock = editor.query("SELECT id FROM trend WHERE id = $1 FOR UPDATE", [id]);
      expect(await pending(lock)).toBe(true);
      await legacy.query("COMMIT");
      await lock;
      // editor, eski yazmanin urettigi tema uyeligini kaldirir
      await editor.query("DELETE FROM trend_term_link WHERE trend_id = $1 AND role = 'member'", [
        id,
      ]);
      await editor.query("COMMIT");
    } finally {
      await legacy.end();
      await editor.end();
    }
    await withClient("app", async (client) => {
      await client.query("UPDATE trend SET trend_type = 'seasonal' WHERE id = $1", [id]);
    });
    await withClient("owner", async (client) => {
      expect(brief(await linksOf(client, id))).toEqual([]); // ogrenci geri gelmedi, sezonluk eklenmedi
      expect(await owned(client, id)).toBe(true);
    });
  });

  it("farkli koleksiyonlardaki eski yazmalar birbirini beklemez", async () => {
    const [x, y] = [await mkTrend("moda"), await mkTrend("guzellik")];
    const a = await connect("app");
    const b = await connect("app");
    try {
      await a.query("BEGIN");
      await a.query("UPDATE trend SET category = 'ogrenci' WHERE id = $1", [x]);
      await b.query("BEGIN");
      const other = b.query("UPDATE trend SET category = 'ev-yasam' WHERE id = $1", [y]);
      expect(await pending(other, 400)).toBe(false);
      await other;
      await Promise.all([a.query("COMMIT"), b.query("COMMIT")]);
    } finally {
      await a.end();
      await b.end();
    }
    await withClient("owner", async (client) => {
      expect(brief(await linksOf(client, x))).toEqual(["member:ogrenci"]);
      expect(brief(await linksOf(client, y))).toEqual(["primary:ev-yasam"]);
    });
  });
});

describe("yetki ve butunluk", () => {
  it("fonksiyonlar PUBLIC/arilla_app tarafindan cagrilamaz; tetikleyici DEFINER, search_path sabit", async () => {
    await inTx("app", async (client) => {
      expect(await sqlState(client, "SELECT trend_term_sync_legacy(-1, 'legacy_sync')")).toBe(
        PRIVILEGE,
      );
      expect(await sqlState(client, "SELECT trend_term_sync_trigger()")).toBe(PRIVILEGE);
      expect(
        await sqlState(client, "SELECT * FROM trend_term_legacy_desired('moda', 'evergreen')"),
      ).toBe(PRIVILEGE);
    });
    await withClient("owner", async (client) => {
      const { rows } = await client.query(
        `SELECT proname, prosecdef, proconfig::text AS cfg, proowner::regrole::text AS owner,
                has_function_privilege('arilla_app', p.oid, 'EXECUTE') AS app_exec
           FROM pg_proc p WHERE proname IN ('trend_term_sync_trigger', 'trend_term_sync_legacy', 'trend_term_legacy_desired')
          ORDER BY proname`,
      );
      const by = Object.fromEntries(rows.map((r) => [r.proname, r]));
      expect(by.trend_term_sync_trigger.prosecdef).toBe(true);
      expect(by.trend_term_sync_legacy.prosecdef).toBe(false);
      for (const fn of rows) {
        expect(fn.app_exec).toBe(false);
        expect(fn.cfg).toContain("search_path");
      }
      // calisma rolu arilla_app degil; tetikleyici sahip rolle kosar (sahiplenme uretmemesinin kosulu)
      expect(by.trend_term_sync_trigger.owner).not.toBe("arilla_app");
    });
  });

  it("gecersiz kaynak reddedilir; terim silinemez (RESTRICT)", async () => {
    await inTx("owner", async (client) => {
      expect(await sqlState(client, "SELECT trend_term_sync_legacy(1, 'editor')")).toBe("P0001");
      expect(await sqlState(client, "DELETE FROM trend_term WHERE slug = 'moda-aksesuar'")).toBe(
        FK,
      );
    });
    await inTx("app", async (client) => {
      expect(await sqlState(client, "DELETE FROM trend_term WHERE slug = 'moda-aksesuar'")).toBe(
        PRIVILEGE,
      );
    });
  });
});

describe("kapsam siniri: kullanici arayuzune etki yok", () => {
  it("eski okuma yolu degismez: trend.category ve trend_type senkronizasyonla degistirilmez", async () => {
    const id = await mkTrend("ogrenci", "seasonal");
    await withClient("owner", async (client) => {
      const { rows } = await client.query("SELECT category, trend_type FROM trend WHERE id = $1", [
        id,
      ]);
      expect(rows[0]).toEqual({ category: "ogrenci", trend_type: "seasonal" });
    });
  });
});
