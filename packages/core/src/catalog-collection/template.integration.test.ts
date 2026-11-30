import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdminActor } from "../admin/capabilities.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import {
  getCollectionOverview,
  getCollectionSchedule,
  startScheduledCollectionRun,
} from "./schedule.ts";
import {
  deleteCollectionTemplate,
  listCollectionTemplates,
  saveCollectionTemplate,
  setCollectionTemplateEnabled,
  TemplateError,
} from "./template.ts";

const HP = "https://www.trendyol.com/hp-laptop-x-b101849-c103108";
const LENOVO = "https://www.trendyol.com/lenovo-laptop-x-b102323-c103108";

/** Karar 0229: kayitli sablonlar, sira donusu ve denetim izi (gercek Postgres). */
describe("toplama sablonlari - entegrasyon (gercek Postgres)", () => {
  let db: Database;
  let admin: AdminActor;
  let previousFlag: string | undefined;
  let previousEnabled: boolean;
  let previousHbEnabled: boolean;
  const suffix = Date.now();
  const on = { flagEnabled: true };

  async function clean() {
    await withOwnerClient(async (c) => {
      await c.query("DELETE FROM collection_template");
      await c.query("DELETE FROM catalog_intake_record");
      await c.query("DELETE FROM collection_unit");
      await c.query("DELETE FROM collection_run WHERE source IN ('trendyol', 'hepsiburada')");
      await c.query("DELETE FROM collection_usage_day");
    });
  }

  beforeAll(async () => {
    previousFlag = process.env.TRENDYOL_COLLECTION_ENABLED;
    process.env.TRENDYOL_COLLECTION_ENABLED = "true";
    db = getTestDb();
    await withOwnerClient(async (c) => {
      const r = await c.query(
        "INSERT INTO app_user (email, role) VALUES ($1, 'admin') RETURNING id",
        [`template-admin-${suffix}@test.local`],
      );
      admin = { userId: Number(r.rows[0].id), role: "admin" };
      const s = await c.query("SELECT enabled FROM collection_source WHERE source = 'trendyol'");
      previousEnabled = s.rows[0]?.enabled === true;
      await c.query("UPDATE collection_source SET enabled = TRUE WHERE source = 'trendyol'");
      const h = await c.query("SELECT enabled FROM collection_source WHERE source = 'hepsiburada'");
      previousHbEnabled = h.rows[0]?.enabled === true;
      await c.query("UPDATE collection_source SET enabled = TRUE WHERE source = 'hepsiburada'");
    });
    await clean();
  });

  afterAll(async () => {
    await clean();
    await withOwnerClient(async (c) => {
      await c.query("UPDATE collection_source SET enabled = $1 WHERE source = 'trendyol'", [
        previousEnabled,
      ]);
      await c.query("UPDATE collection_source SET enabled = $1 WHERE source = 'hepsiburada'", [
        previousHbEnabled,
      ]);
      await c.query(
        "DELETE FROM admin_audit_event WHERE target_type IN ('collection_template', 'collection_run')",
      );
      await c.query("DELETE FROM app_user WHERE email = $1", [
        `template-admin-${suffix}@test.local`,
      ]);
    });
    if (previousFlag === undefined) delete process.env.TRENDYOL_COLLECTION_ENABLED;
    else process.env.TRENDYOL_COLLECTION_ENABLED = previousFlag;
  });

  it("kaydeder, listeler, genisletilmis istek sayisini hesaplar ve denetler", async () => {
    const saved = await saveCollectionTemplate(db, admin, {
      source: "trendyol",
      name: "  Laptop   markalar  ",
      urlsText: `${HP}\n${LENOVO}?utm=x`,
      pagesPerList: 3,
      enabled: true,
    });
    expect(saved.name).toBe("Laptop markalar");
    expect(saved.urls).toEqual([HP, LENOVO]);
    expect(saved.expandedCount).toBe(6);
    const listed = await listCollectionTemplates(db, admin, "trendyol");
    expect(listed.map((t) => t.id)).toEqual([saved.id]);
    const audit = await withOwnerClient((c) =>
      c.query(
        "SELECT action, after FROM admin_audit_event WHERE target_type = 'collection_template' AND target_id = $1",
        [String(saved.id)],
      ),
    );
    expect(audit.rows[0]?.action).toBe("catalog_collection.template_save");
    expect(audit.rows[0]?.after).toMatchObject({ urls: 2, pagesPerList: 3 });
  });

  it("gecersiz adres, yinelenen ad ve yasak kaynak reddedilir", async () => {
    await expect(
      saveCollectionTemplate(db, admin, {
        source: "trendyol",
        name: "Arama",
        urlsText: "https://www.trendyol.com/sr?q=macbook",
        pagesPerList: 1,
        enabled: true,
      }),
    ).rejects.toMatchObject({ code: "invalid_urls" });
    await expect(
      saveCollectionTemplate(db, admin, {
        source: "trendyol",
        name: "Laptop markalar",
        urlsText: HP,
        pagesPerList: 1,
        enabled: true,
      }),
    ).rejects.toMatchObject({ code: "duplicate_name" });
    await expect(
      saveCollectionTemplate(db, admin, {
        source: "hepsiburada",
        name: "x",
        itemsText: HP,
        pagesPerList: 1,
        enabled: true,
      }),
    ).rejects.toMatchObject({ code: "invalid_queries" });
    await expect(
      saveCollectionTemplate(db, admin, {
        source: "bilinmeyen",
        name: "x",
        itemsText: "laptop",
        pagesPerList: 1,
        enabled: true,
      }),
    ).rejects.toBeInstanceOf(TemplateError);
  });

  it("karar 0230: HB sorgu sablonu kaydedilir, zamanlayici sorgulari ve sayfa tavanini kullanir", async () => {
    await clean();
    const saved = await saveCollectionTemplate(db, admin, {
      source: "hepsiburada",
      name: "Telefon",
      itemsText: "iphone 16\n  samsung   galaxy s25 \nIPHONE 16\n# yorum",
      pagesPerList: 3,
      enabled: true,
    });
    expect(saved.kind).toBe("queries");
    expect(saved.queries).toEqual(["iphone 16", "samsung galaxy s25"]);
    expect(saved.urls).toEqual([]);
    expect(saved.expandedCount).toBe(2);
    const audit = await withOwnerClient((c) =>
      c.query(
        "SELECT after FROM admin_audit_event WHERE target_type = 'collection_template' AND target_id = $1",
        [String(saved.id)],
      ),
    );
    expect(audit.rows[0]?.after).toMatchObject({ urls: 0, queries: 2, pagesPerList: 3 });

    const state = await getCollectionSchedule(db, admin, "hepsiburada", on);
    expect(state.template).toMatchObject({
      templateId: saved.id,
      queries: ["iphone 16", "samsung galaxy s25"],
      maxPages: 3,
      urls: [],
    });
    const overview = await getCollectionOverview(db, admin, { flagEnabled: true });
    expect(overview.sources.map((e) => e.source)).toEqual(["hepsiburada", "trendyol"]);
    expect(overview.next).toBe("hepsiburada");

    const started = await startScheduledCollectionRun(db, admin, "hepsiburada", on);
    expect(started.queries).toEqual(["iphone 16", "samsung galaxy s25"]);
    expect(started.maxPages).toBe(3);
    // Acik kosu varken baska kaynak secilmez (tek zamanlanmis kosu).
    const busy = await getCollectionOverview(db, admin, { flagEnabled: true });
    expect(busy.next).toBeNull();
  });

  it("zamanlayici etkin sablonlari sirayla kullanir; kosu acilinca sira doner", async () => {
    await clean();
    const a = await saveCollectionTemplate(db, admin, {
      source: "trendyol",
      name: "A",
      urlsText: HP,
      pagesPerList: 2,
      enabled: true,
    });
    const b = await saveCollectionTemplate(db, admin, {
      source: "trendyol",
      name: "B",
      urlsText: LENOVO,
      pagesPerList: 1,
      enabled: true,
    });
    const first = await getCollectionSchedule(db, admin, "trendyol", on);
    expect(first.template?.templateId).toBe(a.id);
    expect(first.template?.urls).toEqual([HP, `${HP}?pi=2`]);

    const start = await startScheduledCollectionRun(db, admin, "trendyol", on);
    expect(start.urls).toEqual([HP, `${HP}?pi=2`]);
    const next = await getCollectionSchedule(db, admin, "trendyol", on);
    expect(next.template?.templateId).toBe(b.id);
    const lastRun = await withOwnerClient((c) =>
      c.query("SELECT last_run_at FROM collection_template WHERE id = $1", [a.id]),
    );
    expect(lastRun.rows[0]?.last_run_at).not.toBeNull();
  });

  it("kapali sablon secilmez; silinince listeden kalkar", async () => {
    await clean();
    const a = await saveCollectionTemplate(db, admin, {
      source: "trendyol",
      name: "Kapali",
      urlsText: HP,
      pagesPerList: 1,
      enabled: false,
    });
    const none = await getCollectionSchedule(db, admin, "trendyol", on);
    expect(none.template?.templateId).toBeUndefined();
    await setCollectionTemplateEnabled(db, admin, a.id, true);
    const picked = await getCollectionSchedule(db, admin, "trendyol", on);
    expect(picked.template?.templateId).toBe(a.id);
    await deleteCollectionTemplate(db, admin, a.id);
    expect(await listCollectionTemplates(db, admin, "trendyol")).toEqual([]);
    await expect(deleteCollectionTemplate(db, admin, a.id)).rejects.toMatchObject({
      code: "not_found",
    });
  });
});
