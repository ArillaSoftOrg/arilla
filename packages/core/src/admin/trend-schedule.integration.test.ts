/**
 * Yonetim takvim entegrasyonu (karar 0319) - gercek Postgres: liste faz/gorunurluk/uyari alanlari
 * (bayrak kapali/acik), sunucu dogrulamasi (gun siniri, kampanya) ve eski UTC tarihlerinin ilgisiz
 * alan kaydinda DEGISMEMESI.
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import type { AdminActor } from "./capabilities.ts";
import { createTrend, getTrendEditor, updateTrendDetails } from "./trend-collections.ts";
import { listTrendsForAdmin } from "./trends-admin.ts";

const tag = `tsch${Date.now().toString(36)}`;
const NOW = new Date("2026-12-19T12:00:00Z");
const OFF = {};
const ON = { TRENDS_SCHEDULE_POLICY: "on" };

describe("yonetim takvim entegrasyonu - gercek Postgres", () => {
  let db: Database;
  let admin: AdminActor;
  const trendIds: number[] = [];
  const ids: Record<string, number> = {};

  async function q<T>(text: string, params: unknown[] = []): Promise<T[]> {
    return withOwnerClient(async (client) => (await client.query(text, params)).rows as T[]);
  }

  beforeAll(async () => {
    db = getTestDb();
    const [a] = await q<{ id: string }>(
      "INSERT INTO app_user (email, role) VALUES ($1, 'admin') RETURNING id",
      [`${tag}-admin@test.local`],
    );
    admin = { userId: Number(a?.id), role: "admin" };
    const products: number[] = [];
    for (let i = 0; i < 4; i++) {
      const [p] = await q<{ id: string }>(
        `INSERT INTO product (slug, title, primary_image_url, min_price, in_stock_count, offer_count)
         VALUES ($1, $2, 'https://img.test.example/p.jpg', 10000, 1, 1) RETURNING id`,
        [`${tag}-p${i}`, `Ürün ${tag} ${i}`],
      );
      products.push(Number(p?.id));
    }
    const cases: Record<string, [string, string, string | null, string | null, boolean]> = {
      // anahtar: [statu, tur, baslangic, bitis, featured]
      bitmis: ["published", "seasonal", "2026-08-15T00:00:00Z", "2026-10-31T00:00:00Z", true],
      yaklasan: ["published", "seasonal", "2027-04-15T00:00:00Z", "2027-09-30T00:00:00Z", false],
      sezonda: ["published", "seasonal", "2026-12-01T00:00:00Z", "2027-03-01T00:00:00Z", false],
      takvimsiz: ["published", "seasonal", null, null, false],
      taslak: ["draft", "seasonal", "2026-08-15T00:00:00Z", "2026-10-31T00:00:00Z", false],
      kalici: ["published", "evergreen", null, null, false],
    };
    for (const [key, [status, type, from, until, featured]] of Object.entries(cases)) {
      const [t] = await q<{ id: string }>(
        `INSERT INTO trend (slug, title, description, category, status, trend_type, featured, curation, active_from, active_until)
         VALUES ($1, $2, 'Açıklama.', 'moda', $3, $4, $5, 'manual', $6, $7) RETURNING id`,
        [`${tag}-${key}`, `Trend ${key}`, status, type, featured, from, until],
      );
      const id = Number(t?.id);
      ids[key] = id;
      trendIds.push(id);
      for (const [order, productId] of products.entries()) {
        await q("INSERT INTO trend_product (trend_id, product_id, sort_order) VALUES ($1,$2,$3)", [
          id,
          productId,
          order,
        ]);
      }
    }
  });

  afterAll(async () => {
    await q("DELETE FROM admin_audit_event WHERE target_type = 'trend' AND target_id = ANY($1)", [
      trendIds.map(String),
    ]);
    await q("DELETE FROM trend WHERE id = ANY($1)", [trendIds]);
    await q("DELETE FROM product WHERE slug LIKE $1", [`${tag}%`]);
    await q("DELETE FROM app_user WHERE email = $1", [`${tag}-admin@test.local`]);
  });

  async function row(key: string, env: Record<string, string>) {
    const list = await listTrendsForAdmin(db, admin, {}, NOW, env);
    return { list, row: list.rows.find((r) => r.id === ids[key]) };
  }

  it("bayrak kapali: gercek gorunurluk takvimden bagimsiz; politika sonrasi ayri gosterilir", async () => {
    const { list, row: ended } = await row("bitmis", OFF);
    expect(list.policyEnabled).toBe(false);
    expect(ended).toMatchObject({
      phase: "ended",
      visible: true,
      listedNow: true, // bugun hala listede
      listedAfterPolicy: false, // politika acilinca cikar
      indexableNow: true,
    });
    expect(ended?.warnings).toEqual(["published_ended", "featured_inactive"]);
  });

  it("bayrak acik: listedNow takvimi izler; yaklasan noindex", async () => {
    const { list, row: ended } = await row("bitmis", ON);
    expect(list.policyEnabled).toBe(true);
    expect(ended).toMatchObject({ listedNow: false, listedAfterPolicy: false, indexableNow: true });
    const upcoming = (await row("yaklasan", ON)).row;
    expect(upcoming).toMatchObject({ phase: "upcoming", listedNow: false, indexableNow: false });
    expect((await row("sezonda", ON)).row).toMatchObject({ phase: "live", listedNow: true });
    expect((await row("kalici", ON)).row).toMatchObject({ phase: "permanent", listedNow: true });
  });

  it("uyarilar: takvimsiz sezonluk ve suresi dolmus taslak", async () => {
    expect((await row("takvimsiz", OFF)).row?.warnings).toEqual(["seasonal_unscheduled"]);
    expect((await row("taslak", OFF)).row).toMatchObject({
      phase: "ended",
      visible: false,
      listedNow: false,
      warnings: ["draft_expired"],
    });
  });

  it("sunucu dogrulamasi: yeni tarih gun sinirinda olmali, kampanyada iki tarih zorunlu", async () => {
    const base = {
      title: "Takvim testi",
      description: "Açıklama.",
      category: "moda",
      trendType: "seasonal",
      heroImageUrl: null,
    };
    await expect(
      createTrend(db, admin, {
        slug: `${tag}-yeni1`,
        details: { ...base, activeFrom: "2027-01-01T00:00:00Z", activeUntil: null },
        curation: "manual",
        reason: "Test gerekçesi",
      }),
    ).rejects.toThrow(/gün başlangıcı/);
    await expect(
      createTrend(db, admin, {
        slug: `${tag}-yeni2`,
        details: {
          ...base,
          trendType: "campaign",
          activeFrom: "2026-12-31T21:00:00Z",
          activeUntil: null,
        },
        curation: "manual",
        reason: "Test gerekçesi",
      }),
    ).rejects.toThrow(/Kampanya/);
    const created = await createTrend(db, admin, {
      slug: `${tag}-yeni3`,
      details: {
        ...base,
        trendType: "campaign",
        activeFrom: "2026-12-31T21:00:00Z",
        activeUntil: "2027-01-10T21:00:00Z",
      },
      curation: "manual",
      reason: "Test gerekçesi",
    });
    if (created.status === "created") trendIds.push(created.trendId);
    expect(created.status).toBe("created");
  });

  it("eski UTC tarihleri ilgisiz alan kaydinda degismez; yalniz baslik denetime girer", async () => {
    const editor = await getTrendEditor(db, admin, ids.bitmis as number);
    expect(editor).not.toBeNull();
    const details = editor?.details as NonNullable<typeof editor>["details"];
    const iso = (d: Date | null) => d?.toISOString() ?? null;
    const same = {
      ...details,
      activeFrom: iso(details.activeFrom),
      activeUntil: iso(details.activeUntil),
    };
    const result = await updateTrendDetails(db, admin, {
      trendId: ids.bitmis,
      expected: same,
      next: { ...same, title: "Yeni başlık" },
      reason: "Başlık düzeltmesi",
    });
    expect(result.status).toBe("updated");
    const [after] = await q<{ active_from: Date; active_until: Date }>(
      "SELECT active_from, active_until FROM trend WHERE id = $1",
      [ids.bitmis],
    );
    expect(after?.active_from.toISOString()).toBe("2026-08-15T00:00:00.000Z");
    expect(after?.active_until.toISOString()).toBe("2026-10-31T00:00:00.000Z");
    const audit = await q<{ after: Record<string, unknown> }>(
      "SELECT after FROM admin_audit_event WHERE target_type='trend' AND target_id=$1 AND action='trends.update'",
      [String(ids.bitmis)],
    );
    expect(Object.keys(audit.at(-1)?.after ?? {})).toEqual(["title"]);
  });

  it("gun bazli degisiklik Istanbul sinirina yazilir ve denetime girer", async () => {
    const editor = await getTrendEditor(db, admin, ids.sezonda as number);
    const d = editor?.details as NonNullable<typeof editor>["details"];
    const expected = {
      ...d,
      activeFrom: d.activeFrom?.toISOString() ?? null,
      activeUntil: d.activeUntil?.toISOString() ?? null,
    };
    const result = await updateTrendDetails(db, admin, {
      trendId: ids.sezonda,
      expected,
      next: { ...expected, activeUntil: "2027-03-31T21:00:00.000Z" }, // son gun 31 Mart (dahil)
      reason: "Sezonu uzat",
    });
    expect(result.status).toBe("updated");
    await expect(
      updateTrendDetails(db, admin, {
        trendId: ids.sezonda,
        expected: { ...expected, activeUntil: "2027-03-31T21:00:00.000Z" },
        next: { ...expected, activeUntil: "2027-04-01T10:30:00.000Z" },
        reason: "Saatli bitiş",
      }),
    ).rejects.toThrow(/bitişi/);
  });
});
