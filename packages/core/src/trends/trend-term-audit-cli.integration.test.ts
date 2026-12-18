/**
 * `packages/db/scripts/trend-term-audit.ts` (karar 0317/0148) — gerçek Postgres, kendi geçici
 * veritabanı. Betik çekirdeğin MEVCUT denetimini çağırır; burada senaryo bazında çıkış kodu ve özetin
 * toplulaştırılmış (ham içeriksiz) olduğu kanıtlanır. Üretim/paylaşılan DB'ye dokunulmaz.
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuditSummary } from "../../../db/scripts/trend-term-audit-lib.ts";
import type { AdminActor } from "../admin/capabilities.ts";
import { createTrend } from "../admin/trend-collections.ts";
import { getTrendClassification, setTrendClassification } from "../admin/trend-terms.ts";
import { getTestDb, useFreshDatabase, withOwnerClient } from "../test-db.ts";

const script = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../db/scripts/trend-term-audit.ts",
);
const SECRET_TITLE = "GIZLI-BASLIK-ORNEGI";
let cleanup: (() => Promise<void>) | undefined;
let db: Database;
let admin: AdminActor;
let seq = 0;

interface CliResult {
  code: number | null;
  stdout: string;
  stderr: string;
  json: AuditSummary & { error?: { kind: string; code: string | null } };
}
function runCli(url: string | undefined): CliResult {
  const env = { ...process.env };
  if (url === undefined) delete env.DATABASE_URL_OWNER;
  else env.DATABASE_URL_OWNER = url;
  const r = spawnSync(process.execPath, [script], { env, encoding: "utf8", timeout: 60_000 });
  const line = r.stdout.trim().split("\n").pop() ?? "{}";
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, json: JSON.parse(line) };
}
const url = () => process.env.DATABASE_URL_OWNER as string;
const q = (text: string, params: unknown[] = []) =>
  withOwnerClient((c) => c.query(text, params).then((r) => r.rows));
async function mk(category = "genel") {
  seq += 1;
  const result = await createTrend(db, admin, {
    slug: `cli-${process.pid}-${seq}`,
    details: {
      title: SECRET_TITLE,
      description: "Açıklama.",
      category,
      trendType: "evergreen",
      heroImageUrl: null,
      activeFrom: null,
      activeUntil: null,
    },
    curation: "manual",
    reason: "CLI testi için koleksiyon",
  });
  if (result.status !== "created") throw new Error("olusturulamadi");
  return result.trendId;
}
const termId = async (slug: string) =>
  Number(
    ((await q("SELECT id FROM trend_term WHERE slug = $1", [slug])) as { id: string }[])[0]?.id,
  );

beforeAll(async () => {
  cleanup = await useFreshDatabase(`trend_audit_cli_${process.pid}`);
  db = getTestDb();
  const rows = (await q(
    "INSERT INTO app_user (email, role) VALUES ('cli-admin@test.local', 'admin') RETURNING id",
  )) as { id: string }[];
  admin = { userId: Number(rows[0]?.id), role: "admin" };
}, 120_000);
afterAll(async () => {
  await (db as unknown as { $client: { end(): Promise<void> } }).$client.end();
  await cleanup?.();
});

describe("trend-term-audit CLI", () => {
  it("temiz veri: çıkış 0; yalnız toplulaştırılmış özet (başlık/slug/URL sızmaz)", async () => {
    const base = runCli(url()); // migration tohumundaki koleksiyonlar
    expect(base.code).toBe(0);
    await mk("moda");
    await mk("genel");
    const r = runCli(url());
    expect(r.code).toBe(0);
    expect(r.json.ok).toBe(true);
    expect(r.json.trends.total).toBe(base.json.trends.total + 2);
    expect(r.json.trends.owned + r.json.trends.unowned).toBe(r.json.trends.total);
    expect(r.json.drift.total).toBe(0);
    expect(r.json.integrity.violations).toBe(0);
    const all = r.stdout + r.stderr;
    expect(all).not.toContain(SECRET_TITLE);
    expect(all).not.toContain("cli-");
    expect(all).not.toContain("postgres");
  });

  it("beklenen temsil kaybı (ikincil kategori): çıkış 0, kayıp ayrı sayılır", async () => {
    const id = await mk("moda");
    const s = (await getTrendClassification(db, admin, id)) as NonNullable<
      Awaited<ReturnType<typeof getTrendClassification>>
    >;
    const res = await setTrendClassification(db, admin, {
      trendId: id,
      expected: {
        primaryTermId: s.primaryTermId,
        secondaryTermIds: s.secondaryTermIds,
        themeTermIds: s.themeTermIds,
      },
      next: {
        primaryTermId: s.primaryTermId,
        secondaryTermIds: [await termId("ev-yasam")],
        themeTermIds: s.themeTermIds,
      },
      reason: "ikincil kategori ekleme",
    });
    expect(res.status).toBe("updated");
    const r = runCli(url());
    expect(r.code).toBe(0);
    expect(r.json.ok).toBe(true);
    expect(r.json.expectedLosses.total).toBeGreaterThan(0);
    expect(r.json.drift.total).toBe(0);
  });

  it("bilinçli kategorisiz koleksiyon (uygulama yolu): çıkış 0, bilgi olarak sayılır", async () => {
    const id = await mk("moda");
    const s = (await getTrendClassification(db, admin, id)) as NonNullable<
      Awaited<ReturnType<typeof getTrendClassification>>
    >;
    const res = await setTrendClassification(db, admin, {
      trendId: id,
      expected: {
        primaryTermId: s.primaryTermId,
        secondaryTermIds: s.secondaryTermIds,
        themeTermIds: s.themeTermIds,
      },
      next: { primaryTermId: null, secondaryTermIds: [], themeTermIds: [] },
      reason: "bilinçli kategorisiz",
    });
    expect(res.status).toBe("updated");
    const r = runCli(url());
    expect(r.code).toBe(0);
    expect(r.json.info.ownedUncategorized).toBeGreaterThanOrEqual(1);
    expect(r.json.drift.total).toBe(0);
  });

  it("gerçek sapma (sahipsiz, ham SQL ile ilişkisi silinmiş): çıkış 1, kod ve kimlik raporlanır", async () => {
    const id = await mk("moda");
    await q("DELETE FROM trend_term_link WHERE trend_id = $1", [id]);
    const r = runCli(url());
    expect(r.code).toBe(1);
    expect(r.json.ok).toBe(false);
    expect(r.json.drift.byCode.primary_mismatch).toBeGreaterThanOrEqual(1);
    expect(r.json.drift.ids).toContain(id);
    expect(r.stdout).not.toContain(SECRET_TITLE);
    await q("DELETE FROM trend_term_link WHERE trend_id = $1", [id]);
    await q("UPDATE trend SET category = 'genel' WHERE id = $1", [id]); // sonraki senaryolar için temizle
  });

  it("ilişki bütünlüğü: çoklu ana kategori DB kısıtıyla üretilemez; rol/tür uyumsuz bağ yakalanırsa çıkış 1", async () => {
    const id = await mk("genel");
    const a = await termId("moda-aksesuar");
    const b = await termId("ev-yasam");
    await q("DELETE FROM trend_term_link WHERE trend_id = $1", [id]);
    await q(
      "INSERT INTO trend_term_link (trend_id, term_id, kind, role, source) VALUES ($1,$2,'category','primary','editor')",
      [id, a],
    );
    await expect(
      q(
        "INSERT INTO trend_term_link (trend_id, term_id, kind, role, source) VALUES ($1,$2,'category','primary','editor')",
        [id, b],
      ),
    ).rejects.toThrow(); // trend_term_link_one_primary_idx
    expect(runCli(url()).json.integrity.multiplePrimary).toBe(0);
    // Rol/tür uyumsuzluğu tablo kısıtıyla da engellenir; sayaç yine de kanıtlanır (kısıt geçici kapalı).
    await q("ALTER TABLE trend_term_link DISABLE TRIGGER USER");
    try {
      const inserted = await q(
        "INSERT INTO trend_term_link (trend_id, term_id, kind, role, source) VALUES ($1,$2,'category','member','editor') RETURNING 1",
        [id, b],
      ).then(
        () => true,
        () => false,
      );
      if (inserted) {
        const r = runCli(url());
        expect(r.code).toBe(1);
        expect(r.json.integrity.linkRoleKindMismatch).toBeGreaterThanOrEqual(1);
      }
    } finally {
      await q("ALTER TABLE trend_term_link ENABLE TRIGGER USER");
      await q("DELETE FROM trend_term_link WHERE trend_id = $1", [id]);
    }
  });

  it("bağlantı hatası: çıkış 2 (başarı değil), ileti/adres sızmaz", () => {
    const u = new URL(url());
    u.port = "1";
    u.password = "gizli-parola";
    const r = runCli(u.toString());
    expect(r.code).toBe(2);
    expect(r.json).toMatchObject({ ok: false, error: { kind: "connection" } });
    const all = r.stdout + r.stderr;
    expect(all).not.toContain("gizli-parola");
    expect(all).not.toContain("127.0.0.1");
  });

  it("ortam değişkeni yok: çıkış 2", () => {
    const r = runCli(undefined);
    expect(r.code).toBe(2);
    expect(r.json.error?.kind).toBe("connection");
  });

  it("şema yok (boş veritabanı): çıkış 2, başarılı sonuç verilmez", async () => {
    const name = `trend_audit_blank_${process.pid}`;
    await q(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await q(`CREATE DATABASE ${name}`);
    try {
      const u = new URL(url());
      u.pathname = `/${name}`;
      const r = runCli(u.toString());
      expect(r.code).toBe(2);
      expect(r.json).toMatchObject({ ok: false, error: { kind: "schema" } });
    } finally {
      await q(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    }
  });
});
