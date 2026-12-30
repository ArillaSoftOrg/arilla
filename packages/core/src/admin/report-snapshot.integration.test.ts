/**
 * Decision 0378: aggregate counts survive the 90-day deletion of their raw rows.
 * Uses a window in 2001 so that no other test data falls into the asserted periods.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { snapshotReportMetrics } from "./report-snapshot.ts";

describe("report metric snapshots (real Postgres)", () => {
  let db: Database;
  const suffix = Date.now();
  const users: number[] = [];
  const NOW = new Date("2001-04-02T06:30:00+03:00");
  const SINCE = "2001-03-10";

  const clear = () =>
    withOwnerClient((c) =>
      c.query("DELETE FROM report_metric_snapshot WHERE period_start < '2002-01-01'"),
    );

  const value = async (kind: string, start: string, metric: string, segment: string) => {
    const result = await db.execute<{ value: string }>(sql`
      SELECT value FROM report_metric_snapshot
       WHERE period_kind = ${kind} AND period_start = ${start}::date
         AND metric = ${metric} AND segment = ${segment}`);
    return result.rows[0] ? Number(result.rows[0].value) : null;
  };

  beforeAll(async () => {
    db = getTestDb();
    await clear();
    await withOwnerClient(async (c) => {
      for (const role of ["user", "admin"]) {
        const u = await c.query(
          `INSERT INTO app_user (email, role, created_at)
           VALUES ($1, $2, '2001-03-15T12:00:00+03:00') RETURNING id`,
          [`report-${role}-${suffix}@snapshot.test`, role],
        );
        users.push(Number(u.rows[0].id));
      }
      const [user, admin] = users;
      // Two sign-ins of one account on one day, one of the admin; 23:30 UTC is the next day in Istanbul.
      for (const [id, at] of [
        [user, "2001-03-15T10:00:00+03:00"],
        [user, "2001-03-15T23:30:00Z"],
        [user, "2001-03-15T11:00:00+03:00"],
        [admin, "2001-03-15T12:00:00+03:00"],
      ]) {
        await c.query(
          `INSERT INTO auth_event (user_id, kind, provider, created_at)
           VALUES ($1, 'sign_in', 'email', $2)`,
          [id, at],
        );
      }
      await c.query(
        `INSERT INTO search_query_day (day, query_norm, searches, zero_results)
         VALUES ('2001-03-15', $1, 5, 2)`,
        [`snapshot-${suffix}`],
      );
    });
  });

  afterAll(async () => {
    await clear();
    await withOwnerClient(async (c) => {
      await c.query("DELETE FROM search_query_day WHERE query_norm = $1", [`snapshot-${suffix}`]);
      await c.query("DELETE FROM app_user WHERE id = ANY($1)", [users]);
    });
  });

  it("writes Istanbul days and months once, split by role", async () => {
    const first = await snapshotReportMetrics(db, { now: NOW, since: SINCE });
    expect(first.inserted).toBeGreaterThan(0);

    expect(await value("day", "2001-03-15", "sign_ins", "all")).toBe(3);
    expect(await value("day", "2001-03-15", "sign_ins", "external")).toBe(2);
    expect(await value("day", "2001-03-15", "sign_ins", "staff")).toBe(1);
    expect(await value("day", "2001-03-16", "sign_ins", "external")).toBe(1);
    expect(await value("day", "2001-03-15", "active_accounts", "external")).toBe(1);
    expect(await value("month", "2001-03-01", "active_accounts", "all")).toBe(2);
    expect(await value("day", "2001-03-15", "text_searches", "all")).toBe(5);
    expect(await value("day", "2001-03-15", "text_searches_zero", "all")).toBe(2);
    // A finished day without activity is a real zero; today is not written.
    expect(await value("day", "2001-04-01", "chat_messages", "external")).toBe(0);
    expect(await value("day", "2001-04-02", "chat_messages", "external")).toBeNull();
    expect(await value("month", "2001-04-01", "sign_ins", "all")).toBeNull();

    // Cumulative up to yesterday, keyed by that day.
    expect(await value("total", "2001-04-01", "sign_ins", "all")).toBe(4);
    expect(await value("total", "2001-04-01", "active_accounts", "external")).toBe(1);
    expect(await value("total", "2001-04-01", "chat_repeat_accounts", "external")).toBe(0);

    expect((await snapshotReportMetrics(db, { now: NOW, since: SINCE })).inserted).toBe(0);
  });

  it("skips expired periods instead of writing zero", async () => {
    await clear();
    // 90-day sources of 15 March are gone by July; accounts are not deleted by age.
    await snapshotReportMetrics(db, { now: new Date("2001-07-01T06:30:00+03:00"), since: SINCE });
    expect(await value("day", "2001-03-15", "text_searches", "all")).toBeNull();
    expect(await value("month", "2001-03-01", "chat_messages", "all")).toBeNull();
    expect(await value("total", "2001-06-30", "chat_messages", "all")).toBeNull();
    expect(await value("day", "2001-03-15", "accounts_created", "external")).toBe(1);
    expect(await value("day", "2001-03-15", "sign_ins", "all")).toBe(3);
  });

  it("is append-only for the application role", async () => {
    await expect(db.execute(sql`UPDATE report_metric_snapshot SET value = 0`)).rejects.toThrow();
    await expect(db.execute(sql`DELETE FROM report_metric_snapshot`)).rejects.toThrow();
  });
});
