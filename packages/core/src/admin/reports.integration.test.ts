/**
 * Decision 0386: a report is numbered, stored unchanged and downloaded byte for byte.
 * Runs in a year no other fixture uses; everything is rolled back.
 */
import { createHash } from "node:crypto";
import { createDatabase } from "@arilla/db";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { AdminForbiddenError } from "./capabilities.ts";
import {
  generateReport,
  getReport,
  getReportCsv,
  listReports,
  ReportRangeError,
} from "./reports.ts";

const url = process.env.DATABASE_URL;
const NOW = new Date("2026-12-20T12:00:00Z");

describe.skipIf(!url)("usage reports", () => {
  const run = async (work: (tx: never, userId: number) => Promise<void>) => {
    const db = createDatabase(url as string);
    const rollback = new Error("rollback");
    await db
      .transaction(async (tx) => {
        const user = await tx.execute(sql`
          INSERT INTO app_user (email, role, created_at)
          VALUES (${`report-${Date.now()}@example.test`}, 'user', '2026-12-10T10:00:00Z')
          RETURNING id`);
        await work(tx as never, Number(user.rows[0]?.id));
        throw rollback;
      })
      .catch((error) => {
        if (error !== rollback) throw error;
      });
    await db.$client.end();
  };

  it("numbers reports, versions the same period and keeps the CSV hash", async () => {
    await run(async (tx, userId) => {
      const actor = { userId, role: "admin" as const };
      const input = { from: "2026-12-01", to: "2026-12-20" };
      const first = await generateReport(tx, actor, input, { now: NOW });
      const second = await generateReport(tx, actor, input, { now: NOW });
      expect(second.number).not.toBe(first.number);
      expect((await listReports(tx, actor))[0]?.version).toBe(2);

      const report = await getReport(tx, actor, first.number);
      const rows = report?.document.rows ?? [];
      const created = rows.find((row) => row.metric === "accounts_created");
      expect(created?.values.external).toBeGreaterThanOrEqual(1);
      expect(report?.document.incomplete).toBe(true);
      const ga4 = rows.find((row) => row.metric === "ga4_users");
      expect(ga4?.status).toBe("unmeasured");
      expect(ga4?.values.all).toBeNull();

      const file = await getReportCsv(tx, actor, first.number);
      expect(
        createHash("sha256")
          .update(file?.body ?? "", "utf8")
          .digest("hex"),
      ).toBe(report?.sha256);
    });
  });

  it("reports expired raw data without an archive as unmeasured, not zero", async () => {
    await run(async (tx, userId) => {
      const actor = { userId, role: "admin" as const };
      const later = new Date("2027-12-01T12:00:00Z");
      const { number } = await generateReport(
        tx,
        actor,
        { from: "2026-12-05", to: "2026-12-07" },
        { now: later },
      );
      const rows = (await getReport(tx, actor, number))?.document.rows ?? [];
      const messages = rows.find((row) => row.metric === "chat_messages");
      expect(messages?.status).toBe("unmeasured");
      expect(messages?.values.all).toBeNull();
    });
  });

  it("refuses non-admins and impossible periods", async () => {
    await run(async (tx, userId) => {
      await expect(
        generateReport(tx, { userId, role: "moderator" }, { from: "2026-12-01", to: "2026-12-02" }),
      ).rejects.toBeInstanceOf(AdminForbiddenError);
      await expect(
        generateReport(
          tx,
          { userId, role: "admin" },
          { from: "2026-12-05", to: "2026-12-01" },
          { now: NOW },
        ),
      ).rejects.toBeInstanceOf(ReportRangeError);
    });
  });
});
