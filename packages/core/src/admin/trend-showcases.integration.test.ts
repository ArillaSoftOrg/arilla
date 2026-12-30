/**
 * Tematik vitrin servisi ve kamuya açık okuma (karar 0359) — gerçek Postgres, kendi geçici veritabanı
 * (migration'lar + tohum 0151/0161).
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, useFreshDatabase, withOwnerClient } from "../test-db.ts";
import { getPublicTrendsPage } from "../trends/get-trends.ts";
import type { AdminActor } from "./capabilities.ts";
import {
  getTrendShowcase,
  listTrendShowcases,
  reorderShowcaseMembers,
  setShowcaseArchived,
  setShowcaseLimit,
  setShowcaseMember,
  setShowcasePublished,
  setShowcaseSchedule,
} from "./trend-showcases.ts";
import { createTrendTerm, getTrendClassification, setTrendClassification } from "./trend-terms.ts";

let cleanup: (() => Promise<void>) | undefined;
let db: Database;
let admin: AdminActor;
let plain: AdminActor;
const REASON = "vitrin entegrasyon testi";
const ENV = { TRENDS_TERM_READ: "on" };
const trends: number[] = [];

async function q<T>(text: string, params: unknown[] = []): Promise<T[]> {
  return withOwnerClient(async (client) => (await client.query(text, params)).rows as T[]);
}
const termId = async (slug: string) =>
  Number((await q<{ id: string }>("SELECT id FROM trend_term WHERE slug = $1", [slug]))[0]?.id);
const page = (now = new Date()) => getPublicTrendsPage(db, now, ENV);
const sections = async (now?: Date) =>
  (await page(now)).showcases.map((s) => [s.slug, s.trendIds] as const);
const member = (term: number, trendId: number, on = true) =>
  setShowcaseMember(db, admin, { termId: term, trendId, member: on, reason: REASON });

async function makeTheme(slug: string) {
  const result = await createTrendTerm(db, admin, {
    kind: "theme",
    slug,
    label: `Vitrin ${slug}`,
    reason: REASON,
  });
  if (result.status !== "created") throw new Error("olusturulamadi");
  return result.termId;
}

beforeAll(async () => {
  cleanup = await useFreshDatabase(`trend_showcase_${process.pid}`);
  db = getTestDb();
  const user = async (email: string, role: "admin" | "user") => ({
    userId: Number(
      (
        await q<{ id: string }>("INSERT INTO app_user (email, role) VALUES ($1, $2) RETURNING id", [
          email,
          role,
        ])
      )[0]?.id,
    ),
    role,
  });
  admin = await user("vitrin-admin@test.local", "admin");
  plain = await user("vitrin-user@test.local", "user");
  const [brand] = await q<{ id: string }>(
    "INSERT INTO brand (slug, name, name_norm) VALUES ('v-marka', 'Marka', 'marka') RETURNING id",
  );
  const products: number[] = [];
  for (let i = 0; i < 4; i += 1) {
    const [p] = await q<{ id: string }>(
      `INSERT INTO product (slug, title, brand_id, primary_image_url, min_price, in_stock_count, offer_count)
       VALUES ($1, $2, $3, 'https://img.example/u.jpg', 1000, 1, 1) RETURNING id`,
      [`v-urun-${i}`, `Ürün ${i}`, brand?.id],
    );
    products.push(Number(p?.id));
  }
  // 0..2 yayında, 3 taslak. Kategori 'genel': tetikleyici tema eklemez.
  for (let i = 0; i < 4; i += 1) {
    const [t] = await q<{ id: string }>(
      `INSERT INTO trend (slug, title, description, category, status, sort_order)
       VALUES ($1, $2, 'Açıklama.', 'genel', $3, $4) RETURNING id`,
      [`v-trend-${i}`, `Koleksiyon ${i}`, i === 3 ? "draft" : "published", i],
    );
    trends.push(Number(t?.id));
    for (const [order, productId] of products.entries()) {
      await q("INSERT INTO trend_product (trend_id, product_id, sort_order) VALUES ($1, $2, $3)", [
        t?.id,
        productId,
        order,
      ]);
    }
  }
}, 120_000);

afterAll(async () => {
  await cleanup?.();
});

describe("tematik vitrinler", () => {
  const [a, b, c, draft] = [0, 1, 2, 3];
  const id = (i: number) => trends[i] as number;

  it("tohum: yalnız Öğrenci yayında, sınır 3; boş vitrin gösterilmez", async () => {
    const { limit, rows } = await listTrendShowcases(db, admin);
    expect(limit).toBe(3);
    expect(rows.filter((r) => r.published).map((r) => r.slug)).toEqual(["ogrenci"]);
    expect(await sections()).toEqual([]);
  });

  it("yetkisiz rol reddedilir", async () => {
    await expect(listTrendShowcases(db, plain)).rejects.toThrow();
    await expect(
      setShowcasePublished(db, plain, { termId: 1, published: true, reason: REASON }),
    ).rejects.toThrow();
  });

  it("yeni vitrin taslaktır; koleksiyon ekle + yayınla ile görünür; çoklu üyelik kopyasız", async () => {
    const ev = await makeTheme("yeni-ev");
    const hediye = await makeTheme("hediye");
    for (const t of [a, b, draft]) expect(await member(ev, id(t))).toEqual({ status: "updated" });
    expect(await member(hediye, id(a))).toEqual({ status: "updated" });
    expect(await member(hediye, id(a))).toEqual({ status: "unchanged" });
    expect(await sections()).toEqual([]);
    for (const termId of [ev, hediye]) {
      await setShowcasePublished(db, admin, { termId, published: true, reason: REASON });
    }
    expect(await sections()).toEqual([
      ["yeni-ev", [id(a), id(b)]],
      ["hediye", [id(a)]],
    ]);
    // Kopya yok: bu testin koleksiyon sayısı değişmedi (veritabanında migration koleksiyonları da var).
    const [count] = await q<{ n: string }>(
      "SELECT count(*) AS n FROM trend WHERE slug LIKE 'v-trend-%'",
    );
    expect(Number(count?.n)).toBe(4);
    const preview = await getTrendShowcase(db, admin, ev);
    expect(preview?.preview.find((s) => s.slug === "yeni-ev")?.trendIds).toEqual([id(a), id(b)]);
    expect(preview?.showcase.members.map((m) => [m.trendId, m.hidden])).toEqual([
      [id(a), null],
      [id(b), null],
      [id(draft), { kind: "status" }],
    ]);
  });

  it("sıra kaydedilir, bayat liste reddedilir, sınıflandırma kaydı sırayı bozmaz", async () => {
    const ev = await termId("yeni-ev");
    await member(ev, id(c));
    const before = (await getTrendShowcase(db, admin, ev))?.showcase.members.map((m) => m.trendId);
    const ordered = [id(c), id(b), id(a), id(draft)];
    const input = { termId: ev, orderedIds: ordered, expectedIds: before, reason: REASON };
    expect(await reorderShowcaseMembers(db, admin, input)).toEqual({ status: "updated" });
    expect(await reorderShowcaseMembers(db, admin, input)).toEqual({ status: "conflict" });
    expect((await sections())[0]).toEqual(["yeni-ev", [id(c), id(b), id(a)]]);

    const state = await getTrendClassification(db, admin, id(c));
    const shape = {
      primaryTermId: state?.primaryTermId ?? null,
      secondaryTermIds: state?.secondaryTermIds ?? [],
      themeTermIds: state?.themeTermIds ?? [],
    };
    await setTrendClassification(db, admin, {
      trendId: id(c),
      expected: shape,
      next: { ...shape, primaryTermId: await termId("ev-yasam") },
      reason: REASON,
    });
    expect((await sections())[0]).toEqual(["yeni-ev", [id(c), id(b), id(a)]]);
  });

  it("tarih penceresi: başlangıç dahil, bitiş günü dahil; bayat tarih çakışır", async () => {
    const ev = await termId("yeni-ev");
    const schedule = (expected: [string | null, string | null], next: [string, string]) =>
      setShowcaseSchedule(db, admin, {
        termId: ev,
        expectedFirstDay: expected[0],
        expectedLastDay: expected[1],
        firstDay: next[0],
        lastDay: next[1],
        reason: REASON,
      });
    expect(await schedule([null, null], ["2030-03-01", "2030-03-10"])).toEqual({
      status: "updated",
    });
    expect(await schedule([null, null], ["2030-04-01", "2030-04-10"])).toEqual({
      status: "conflict",
    });
    const slugs = async (iso: string) => (await sections(new Date(iso))).map(([s]) => s);
    expect(await slugs("2030-02-28T20:59:59Z")).not.toContain("yeni-ev");
    expect(await slugs("2030-02-28T21:00:00Z")).toContain("yeni-ev");
    expect(await slugs("2030-03-10T20:59:59Z")).toContain("yeni-ev");
    expect(await slugs("2030-03-10T21:00:00Z")).not.toContain("yeni-ev");
    await expect(
      schedule(["2030-03-01", "2030-03-10"], ["2030-05-02", "2030-05-01"]),
    ).rejects.toThrow(/Başlangıç/);
  });

  it("sınır ve arşiv: sınır sıradaki ilk vitrinleri seçer; arşiv yayından kaldırır", async () => {
    const hediye = await termId("hediye");
    expect(await setShowcaseLimit(db, admin, { limit: 0, expected: 3, reason: REASON })).toEqual({
      status: "updated",
    });
    expect(await sections()).toEqual([]);
    await setShowcaseLimit(db, admin, { limit: 3, expected: 0, reason: REASON });
    expect(
      await setShowcaseArchived(db, admin, { termId: hediye, archived: true, reason: REASON }),
    ).toEqual({ status: "updated" });
    expect((await sections()).map(([s]) => s)).not.toContain("hediye");
    expect(
      await setShowcasePublished(db, admin, { termId: hediye, published: true, reason: REASON }),
    ).toEqual({ status: "archived" });
    expect(await member(hediye, id(b))).toEqual({ status: "archived" });
    await setShowcaseArchived(db, admin, { termId: hediye, archived: false, reason: REASON });
    expect((await getTrendShowcase(db, admin, hediye))?.showcase).toMatchObject({
      phase: "draft",
      memberCount: 1,
    });
  });

  it("çıkarma yalnız bağlantıyı kaldırır; kategori terimi vitrin değildir; denetim yazılır", async () => {
    const hediye = await termId("hediye");
    expect(await member(hediye, id(a), false)).toEqual({ status: "updated" });
    const [left] = await q<{ n: string }>("SELECT count(*) AS n FROM trend WHERE id = $1", [id(a)]);
    expect(Number(left?.n)).toBe(1);
    expect(await member(await termId("ev-yasam"), id(a))).toEqual({ status: "not_found" });
    const actions = await q<{ action: string }>(
      "SELECT DISTINCT action FROM admin_audit_event WHERE action LIKE 'trend_showcases.%' ORDER BY 1",
    );
    expect(actions.map((r) => r.action)).toEqual([
      "trend_showcases.archive",
      "trend_showcases.limit",
      "trend_showcases.members",
      "trend_showcases.order",
      "trend_showcases.publish",
      "trend_showcases.schedule",
    ]);
  });

  it("tohum yeniden çalışınca editörün yayından kaldırdığı vitrin açılmaz", async () => {
    const ogrenci = await termId("ogrenci");
    await setShowcasePublished(db, admin, { termId: ogrenci, published: false, reason: REASON });
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    await q(
      readFileSync(
        join(import.meta.dirname, "../../../db/migrations/0161_trend_showcase_seed.sql"),
        "utf8",
      ),
    );
    const [row] = await q<{ showcase_published: boolean }>(
      "SELECT showcase_published FROM trend_term WHERE id = $1",
      [ogrenci],
    );
    expect(row?.showcase_published).toBe(false);
  });
});
