/**
 * Decision 0368: admin pages read precomputed statistics. Regression for the production 500s of
 * Mağazalar, Beslemeler, Katalog kalitesi and SEO tanısı (counts over tens of millions of rows on
 * every page open).
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { readOnly } from "./bounds.ts";
import { type AdminActor, AdminForbiddenError } from "./capabilities.ts";
import { type CatalogQualityFinding, readCatalogQualityReport } from "./catalog-quality.ts";
import { feedsOverview } from "./feeds.ts";
import { getMerchantDetail, listMerchants } from "./merchants.ts";
import { readCatalogFreshness } from "./quality-insights.ts";
import { readSeoDiagnostics, type SeoDiagnostics } from "./seo.ts";
import { ADMIN_STAT_KEYS, readAdminStat } from "./stat-snapshot.ts";
import {
  ADMIN_STATS_JOB,
  ADMIN_STATS_LOCK,
  keepLastGoodFindings,
  keepLastGoodSitemap,
  refreshAdminStats,
} from "./stats-refresh.ts";

describe("admin statistics snapshots (real Postgres)", () => {
  let db: Database;
  const suffix = Date.now();
  const slug = `stats-merchant-${suffix}`;
  let merchantId = 0;
  const admin: AdminActor = { userId: 0, role: "admin" };

  const clear = () => withOwnerClient((client) => client.query("DELETE FROM admin_stat_snapshot"));

  const addOffer = (externalId: string) =>
    withOwnerClient((client) =>
      client.query(
        `INSERT INTO offer (merchant_id, external_id, url, title_raw, is_active)
         VALUES ($1, $2, $3, 'Stats offer', TRUE)`,
        [merchantId, externalId, `https://stats.test/${externalId}`],
      ),
    );

  const listed = async () => {
    const result = await listMerchants(db, admin, { search: slug });
    return { stat: result.offerStats, row: result.rows[0] };
  };

  beforeAll(async () => {
    db = getTestDb();
    await withOwnerClient(async (client) => {
      const m = await client.query(
        `INSERT INTO merchant (slug, name, domain, source_type, is_active)
         VALUES ($1, 'Stats Merchant', $2, 'xml_feed', TRUE) RETURNING id`,
        [slug, `${slug}.test`],
      );
      merchantId = Number(m.rows[0].id);
    });
    await addOffer("s-1");
    await addOffer("s-2");
  });

  beforeEach(clear);

  afterAll(async () => {
    await clear();
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM offer WHERE merchant_id = $1", [merchantId]);
      await client.query("DELETE FROM merchant WHERE id = $1", [merchantId]);
    });
  });

  it("before the first run every page still loads and shows unknown, not zero", async () => {
    const { stat, row } = await listed();
    expect(stat.state).toBe("missing");
    expect(row).toMatchObject({ offersTotal: null, offersActive: null, offersUnmatched: null });
    expect(await getMerchantDetail(db, admin, slug)).toMatchObject({ offersTotal: null });

    const feeds = await feedsOverview(db, admin);
    expect(feeds.memberStats.state).toBe("missing");
    expect(feeds.feeds.every((f) => f.memberOffers === null)).toBe(true);

    expect((await readCatalogFreshness(db, admin)).state).toBe("missing");
    expect((await readCatalogQualityReport(db, admin)).state).toBe("missing");
    expect((await readSeoDiagnostics(db, admin)).state).toBe("missing");
  });

  it("computes every section and records the run", async () => {
    const results = (await refreshAdminStats(db, "manual")).sections;
    expect(results.map((r) => [r.key, r.ok])).toEqual(ADMIN_STAT_KEYS.map((key) => [key, true]));

    const { stat, row } = await listed();
    expect(stat.state).toBe("ready");
    expect(row).toMatchObject({ offersTotal: 2, offersActive: 2, offersUnmatched: 2 });

    const freshness = await readCatalogFreshness(db, admin);
    expect(freshness.state === "ready" && freshness.data.activeOffers).toBeGreaterThanOrEqual(2);
    const quality = await readCatalogQualityReport(db, admin);
    expect(quality.state === "ready" && quality.data.checkedAt).toBeInstanceOf(Date);
    const seo = await readSeoDiagnostics(db, admin);
    expect(seo.state === "ready" && seo.data.generatedAt).toBeInstanceOf(Date);

    const run = await db.execute<{ status: string }>(
      sql`SELECT status FROM job_run WHERE job = ${ADMIN_STATS_JOB} ORDER BY id DESC LIMIT 1`,
    );
    expect(run.rows[0]?.status).toBe("success");
  });

  it("the request path does not count offers: it serves the snapshot until the next run", async () => {
    await refreshAdminStats(db, "manual", { sections: ["merchant_offers"] });
    await addOffer(`s-late-${Date.now()}`);
    const before = await listed();
    expect(before.row?.offersTotal).toBe(2);

    await refreshAdminStats(db, "manual", { sections: ["merchant_offers"] });
    expect((await listed()).row?.offersTotal).toBe(3);
  });

  it("a merchant added after the run is unknown, not zero", async () => {
    await refreshAdminStats(db, "manual", { sections: ["merchant_offers"] });
    const late = `${slug}-late`;
    await withOwnerClient((client) =>
      client.query(
        `INSERT INTO merchant (slug, name, domain, source_type, is_active)
         VALUES ($1, 'Stats Late', $2, 'xml_feed', TRUE)`,
        [late, `${late}.test`],
      ),
    );
    try {
      expect(await getMerchantDetail(db, admin, late)).toMatchObject({ offersTotal: null });
    } finally {
      await withOwnerClient((client) =>
        client.query("DELETE FROM merchant WHERE slug = $1", [late]),
      );
    }
  });

  it("a failing section keeps its previous snapshot and the others still update", async () => {
    await refreshAdminStats(db, "manual", { sections: ["merchant_offers"] });
    const first = await readAdminStat(db, "merchant_offers");

    // A 1 ms budget makes the database cancel the heavy statements.
    const run1 = await withOwnerClient(async (client) => {
      await client.query("BEGIN");
      await client.query("LOCK TABLE offer IN ACCESS EXCLUSIVE MODE");
      try {
        return await refreshAdminStats(db, "manual", {
          sections: ["merchant_offers", "feed_members"],
          timeoutMs: 200,
        });
      } finally {
        await client.query("ROLLBACK");
      }
    });
    const results = run1.sections;
    expect(results.map((r) => r.ok)).toEqual([false, true]);
    expect(results[0]?.error).toContain("57014");
    expect(await readAdminStat(db, "merchant_offers")).toEqual(first);

    const run = await db.execute<{ status: string; error_summary: string }>(
      sql`SELECT status, error_summary FROM job_run WHERE job = ${ADMIN_STATS_JOB}
           ORDER BY id DESC LIMIT 1`,
    );
    expect(run.rows[0]?.status).toBe("partial");
    expect(run.rows[0]?.error_summary).toContain("merchant_offers");
  });

  it("only one run at a time: a second one is skipped and recorded as such", async () => {
    await refreshAdminStats(db, "manual", { sections: ["merchant_offers"] });
    const before = await readAdminStat(db, "merchant_offers");

    const held = await withOwnerClient(async (client) => {
      await client.query("SELECT pg_advisory_lock(hashtext($1))", [ADMIN_STATS_LOCK]);
      try {
        return await refreshAdminStats(db, "manual", { sections: ["merchant_offers"] });
      } finally {
        await client.query("SELECT pg_advisory_unlock(hashtext($1))", [ADMIN_STATS_LOCK]);
      }
    });
    expect(held).toEqual({ skipped: true, sections: [] });
    expect(await readAdminStat(db, "merchant_offers")).toEqual(before);
    const run = await db.execute<{ status: string; outcome: string }>(
      sql`SELECT status, detail->>'outcome' AS outcome FROM job_run WHERE job = ${ADMIN_STATS_JOB}
           ORDER BY id DESC LIMIT 1`,
    );
    expect(run.rows[0]).toEqual({ status: "partial", outcome: "skipped_locked" });

    // The lock is released after a run, so the next one works.
    const next = await refreshAdminStats(db, "manual", { sections: ["merchant_offers"] });
    expect(next.skipped).toBe(false);
  });

  it("two concurrent runs never both compute", async () => {
    const runs = await Promise.all([
      refreshAdminStats(db, "manual"),
      refreshAdminStats(db, "manual"),
    ]);
    expect(runs.filter((r) => r.skipped)).toHaveLength(1);
  });

  it("a failed quality check or sitemap count keeps the last good value and its time", () => {
    const finding = (key: string, severity: "warning" | "unknown", count: number | null) =>
      ({ key, severity, count }) as unknown as CatalogQualityFinding;
    const first = {
      checkedAt: new Date("2026-01-01T00:00:00Z"),
      findings: [finding("a", "warning", 7), finding("b", "warning", 3)],
    };
    const second = keepLastGoodFindings(
      {
        checkedAt: new Date("2026-01-02T00:00:00Z"),
        findings: [finding("a", "unknown", null), finding("b", "warning", 4)],
      },
      first,
    );
    expect(second.findings.map((f) => f.count)).toEqual([7, 4]);
    expect(second.carriedFrom).toEqual({ a: "2026-01-01T00:00:00.000Z" });
    // Failing again keeps the original time, not the time of the run that only copied it.
    const third = keepLastGoodFindings(
      { checkedAt: new Date("2026-01-03T00:00:00Z"), findings: [finding("a", "unknown", null)] },
      second,
    );
    expect(third.carriedFrom).toEqual({ a: "2026-01-01T00:00:00.000Z" });
    expect(third.findings[0]?.count).toBe(7);

    const seo = (at: string, sitemap: SeoDiagnostics["sitemap"]) =>
      ({ generatedAt: new Date(at), sitemap }) as unknown as SeoDiagnostics;
    const sitemap = { eligibleTotal: 5 } as unknown as SeoDiagnostics["sitemap"];
    const kept = keepLastGoodSitemap(
      seo("2026-01-02T00:00:00Z", null),
      seo("2026-01-01T00:00:00Z", sitemap),
    );
    expect(kept.sitemap).toEqual(sitemap);
    expect(kept.sitemapCarriedFrom).toBe("2026-01-01T00:00:00.000Z");
    expect(keepLastGoodSitemap(seo("2026-01-02T00:00:00Z", null), null).sitemap).toBeNull();
  });

  it("an unreadable snapshot is an error state, not a thrown page or a zero", async () => {
    const broken = {
      transaction: () => Promise.reject(new Error("boom")),
    } as unknown as Database;
    expect(await readAdminStat(broken, "seo")).toEqual({ state: "error" });
  });

  it("readers keep their capability checks", async () => {
    const nobody = { userId: 0, role: "user" } as unknown as AdminActor;
    await expect(readSeoDiagnostics(db, nobody)).rejects.toThrow(AdminForbiddenError);
    await expect(readCatalogFreshness(db, nobody)).rejects.toThrow(AdminForbiddenError);
    await expect(readCatalogQualityReport(db, nobody)).rejects.toThrow(AdminForbiddenError);
  });

  it("the request-path ceiling of readOnly is unchanged", async () => {
    const shown = await readOnly(db, 10 * 60_000, async (tx) => {
      const r = await tx.execute<{ statement_timeout: string }>(sql`SHOW statement_timeout`);
      return r.rows[0]?.statement_timeout;
    });
    expect(shown).toBe("30s");
  });
});
