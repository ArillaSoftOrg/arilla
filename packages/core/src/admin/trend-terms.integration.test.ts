/**
 * Trend kategori/tema servisleri (karar 0317, F2) — gerçek Postgres, kendi geçici veritabanı
 * (boş katalog, migration'lar uygulanmış; tohum 0151). Üretim ve paylaşılan veritabanına dokunulmaz.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, useFreshDatabase, withOwnerClient } from "../test-db.ts";
import { auditTrendClassificationEquivalence } from "../trends/trend-term-equivalence.ts";
import { termSlugProblem } from "../trends/trend-term-projection.ts";
import type { AdminActor } from "./capabilities.ts";
import { createTrend, saveTrendEditor, updateTrendDetails } from "./trend-collections.ts";
import {
  createTrendTerm,
  getTrendClassification,
  getTrendEquivalenceReport,
  listTrendClassifications,
  listTrendTerms,
  renameTrendTerm,
  reorderTrendTerms,
  setTrendClassification,
  setTrendTermDescription,
  setTrendTermPriority,
  setTrendTermVisibility,
} from "./trend-terms.ts";

let cleanup: (() => Promise<void>) | undefined;
let db: Database;
let admin: AdminActor;
let plain: AdminActor;
const ghost: AdminActor = { userId: 9_000_000_000_000, role: "admin" };
const REASON = "F2 entegrasyon testi";

async function q<T>(text: string, params: unknown[] = []): Promise<T[]> {
  return withOwnerClient(async (client) => (await client.query(text, params)).rows as T[]);
}
async function termId(slug: string): Promise<number> {
  return Number(
    (await q<{ id: string }>("SELECT id FROM trend_term WHERE slug = $1", [slug]))[0]?.id,
  );
}
const ids = (...slugs: string[]) => Promise.all(slugs.map(termId));
async function shape(trendId: number) {
  const rows = await q<{ role: string; slug: string; source: string }>(
    `SELECT l.role, t.slug, l.source FROM trend_term_link l JOIN trend_term t ON t.id = l.term_id
      WHERE l.trend_id = $1 ORDER BY l.role, l.sort_order, t.slug`,
    [trendId],
  );
  return {
    primary: rows.find((r) => r.role === "primary")?.slug ?? null,
    secondary: rows.filter((r) => r.role === "secondary").map((r) => r.slug),
    themes: rows.filter((r) => r.role === "member").map((r) => r.slug),
    sources: [...new Set(rows.map((r) => r.source))],
  };
}
async function owned(trendId: number) {
  return (await q("SELECT 1 FROM trend_term_ownership WHERE trend_id = $1", [trendId])).length > 0;
}
async function category(trendId: number) {
  return (await q<{ category: string }>("SELECT category FROM trend WHERE id = $1", [trendId]))[0]
    ?.category;
}
const audits = (target: "trend" | "trend_term", id: number | string) =>
  q<{
    action: string;
    before: Record<string, unknown> | null;
    after: Record<string, unknown>;
    reason: string;
  }>(
    "SELECT action, before, after, reason FROM admin_audit_event WHERE target_type = $1 AND target_id = $2 ORDER BY id",
    [target, String(id)],
  );
let seq = 0;
const details = (cat = "genel", trendType = "evergreen") => ({
  title: "Test koleksiyonu",
  description: "Açıklama.",
  category: cat,
  trendType,
  heroImageUrl: null,
  activeFrom: null,
  activeUntil: null,
});
async function mk(cat = "genel", trendType = "evergreen", classification?: unknown) {
  seq += 1;
  const result = await createTrend(db, admin, {
    slug: `f2-${process.pid}-${seq}`,
    details: details(cat, trendType),
    curation: "manual",
    reason: REASON,
    ...(classification === undefined ? {} : { classification }),
  });
  if (result.status !== "created") throw new Error("olusturulamadi");
  return result.trendId;
}
const empty = { primaryTermId: null, secondaryTermIds: [], themeTermIds: [] };
async function classify(trendId: number, expected: unknown, next: unknown, actor = admin) {
  return setTrendClassification(db, actor, { trendId, expected, next, reason: REASON });
}
async function currentShape(trendId: number) {
  const s = await getTrendClassification(db, admin, trendId);
  if (!s) throw new Error("yok");
  return {
    primaryTermId: s.primaryTermId,
    secondaryTermIds: s.secondaryTermIds,
    themeTermIds: s.themeTermIds,
  };
}
async function pending<T>(promise: Promise<T>, ms = 300) {
  const marker = Symbol("pending");
  const w = await Promise.race([
    promise.then(() => "done"),
    new Promise((r) => setTimeout(() => r(marker), ms)),
  ]);
  return w === marker;
}

beforeAll(async () => {
  cleanup = await useFreshDatabase(`trend_term_svc_${process.pid}`);
  db = getTestDb();
  const [a] = await q<{ id: string }>(
    "INSERT INTO app_user (email, role) VALUES ('f2-admin@test.local', 'admin') RETURNING id",
  );
  admin = { userId: Number(a?.id), role: "admin" };
  const [u] = await q<{ id: string }>(
    "INSERT INTO app_user (email, role) VALUES ('f2-user@test.local', 'user') RETURNING id",
  );
  plain = { userId: Number(u?.id), role: "user" };
}, 120_000);
afterAll(async () => {
  // Havuzu once kapat: DROP ... FORCE bosta kalan baglantilari oldurup yakalanmamis hata uretmesin.
  await (db as unknown as { $client: { end(): Promise<void> } }).$client.end();
  await cleanup?.();
});

describe("yetkilendirme", () => {
  it("trends.manage olmayan rol hicbir servisi cagiramaz", async () => {
    const t = await termId("moda-aksesuar");
    await expect(listTrendTerms(db, plain)).rejects.toThrow();
    await expect(
      createTrendTerm(db, plain, {
        kind: "category",
        slug: "yetkisiz",
        label: "Y",
        reason: REASON,
      }),
    ).rejects.toThrow();
    await expect(
      renameTrendTerm(db, plain, {
        termId: t,
        expectedLabel: "Moda & Aksesuar",
        label: "X",
        reason: REASON,
      }),
    ).rejects.toThrow();
    await expect(
      setTrendTermVisibility(db, plain, {
        termId: t,
        expectedVisible: true,
        visible: false,
        reason: REASON,
      }),
    ).rejects.toThrow();
    await expect(
      reorderTrendTerms(db, plain, {
        kind: "theme",
        orderedIds: [],
        expectedIds: [],
        reason: REASON,
      }),
    ).rejects.toThrow();
    await expect(classify(1, empty, empty, plain)).rejects.toThrow();
    expect((await q("SELECT 1 FROM trend_term WHERE slug = 'yetkisiz'")).length).toBe(0);
  });
});

describe("terim listeleme ve olusturma", () => {
  it("tohum listesi sirali; tur filtresi; gizliler dahil; kullanim sayisi", async () => {
    const all = await listTrendTerms(db, admin);
    expect(all.filter((t) => t.kind === "category")).toHaveLength(12);
    expect(all.filter((t) => t.kind === "theme").map((t) => t.slug)).toEqual([
      "sezonluk",
      "ogrenci",
    ]);
    const cats = await listTrendTerms(db, admin, { kind: "category" });
    expect(cats.every((t) => t.kind === "category")).toBe(true);
    expect(cats.map((t) => t.sortOrder)).toEqual(
      [...cats.map((t) => t.sortOrder)].sort((a, b) => a - b),
    );
    await expect(listTrendTerms(db, admin, { kind: "audience" })).rejects.toThrow();
  });

  it("olusturma: siranin sonuna +10, denetim, slug cakismasi, gecersiz/ayrilmis slug reddi", async () => {
    const before = (await listTrendTerms(db, admin, { kind: "category" })).at(-1)?.sortOrder ?? 0;
    const created = await createTrendTerm(db, admin, {
      kind: "category",
      slug: "f2-yeni-kategori",
      label: "  Yeni   Kategori ",
      reason: REASON,
    });
    expect(created.status).toBe("created");
    const row = (await listTrendTerms(db, admin, { kind: "category" })).find(
      (t) => t.slug === "f2-yeni-kategori",
    );
    expect(row).toMatchObject({
      label: "Yeni Kategori",
      sortOrder: before + 10,
      isVisible: true,
      trendCount: 0,
    });
    expect(
      await createTrendTerm(db, admin, {
        kind: "theme",
        slug: "f2-yeni-kategori",
        label: "X",
        reason: REASON,
      }),
    ).toEqual({ status: "slug_taken" });
    for (const slug of ["Buyuk", "moda", "ogrenci", "tema-x", "sekme-x"]) {
      await expect(
        createTrendTerm(db, admin, { kind: "category", slug, label: "X", reason: REASON }),
      ).rejects.toThrow();
    }
    await expect(
      createTrendTerm(db, admin, { kind: "theme", slug: "yaz-baslik", label: "X", reason: REASON }),
    ).rejects.toThrow();
    await expect(
      createTrendTerm(db, admin, {
        kind: "category",
        slug: "f2-etiketsiz",
        label: "  ",
        reason: REASON,
      }),
    ).rejects.toThrow();
    await expect(
      createTrendTerm(db, admin, {
        kind: "category",
        slug: "f2-gerekcesiz",
        label: "X",
        reason: "x",
      }),
    ).rejects.toThrow();
    const log = await audits("trend_term", row?.id ?? 0);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ action: "trend_terms.create", before: null, reason: REASON });
  });

  it("TS slug dogrulayicisi veritabani CHECK'leriyle ayni karari verir", async () => {
    const samples = [
      "ok-slug",
      "Buyuk",
      "moda",
      "genel",
      "ogrenci",
      "tema-a",
      "sekme-a",
      "a-baslik",
      "a--b",
      "-a",
      "x".repeat(61),
      "x".repeat(60),
      "all",
      "now",
      "seasonal",
      "featured",
      "guzellik",
    ];
    for (const kind of ["category", "theme"] as const) {
      for (const slug of samples) {
        const dbOk = await withOwnerClient(async (client) => {
          await client.query("BEGIN");
          try {
            await client.query("INSERT INTO trend_term (kind, slug, label) VALUES ($1, $2, 'T')", [
              kind,
              slug,
            ]);
            return true;
          } catch (error) {
            const code = (error as { code?: string }).code;
            return code === "23505" ? null : false; // tekil = CHECK'ten gecti
          } finally {
            await client.query("ROLLBACK");
          }
        });
        if (dbOk === null) continue; // zaten tohumlu slug: CHECK karari ayri test edilemez
        expect(termSlugProblem(kind, slug) === null, `${kind}:${slug}`).toBe(dbOk);
      }
    }
  });
});

describe("etiket, gorunurluk, siralama", () => {
  it("etiket: guncelle / ayni / bayat beklenen; slug degismez; denetim", async () => {
    const t = await createTrendTerm(db, admin, {
      kind: "theme",
      slug: "f2-tema",
      label: "Tema A",
      reason: REASON,
    });
    if (t.status !== "created") throw new Error();
    expect(
      await renameTrendTerm(db, admin, {
        termId: t.termId,
        expectedLabel: "Tema A",
        label: "Tema B",
        reason: REASON,
      }),
    ).toEqual({ status: "updated" });
    expect(
      await renameTrendTerm(db, admin, {
        termId: t.termId,
        expectedLabel: "Tema B",
        label: "Tema B",
        reason: REASON,
      }),
    ).toEqual({ status: "unchanged" });
    expect(
      await renameTrendTerm(db, admin, {
        termId: t.termId,
        expectedLabel: "Tema A",
        label: "Tema C",
        reason: REASON,
      }),
    ).toEqual({ status: "conflict" });
    expect(
      await renameTrendTerm(db, admin, {
        termId: 9_999_999,
        expectedLabel: "x",
        label: "Y",
        reason: REASON,
      }),
    ).toEqual({ status: "not_found" });
    expect(
      (
        await q<{ slug: string; label: string }>(
          "SELECT slug, label FROM trend_term WHERE id = $1",
          [t.termId],
        )
      )[0],
    ).toEqual({ slug: "f2-tema", label: "Tema B" });
    const log = await audits("trend_term", t.termId);
    expect(log.map((l) => l.action)).toEqual(["trend_terms.create", "trend_terms.update"]);
    expect(log[1]).toMatchObject({
      before: { slug: "f2-tema", label: "Tema A" },
      after: { label: "Tema B" },
    });
  });

  it("gizleme: ilisiki korunur, yeni atama reddedilir, mevcut atama kalir, geri acilabilir", async () => {
    const [primary, hobby] = await ids("moda-aksesuar", "hobi-eglence");
    const trendId = await mk();
    expect(await classify(trendId, empty, { ...empty, primaryTermId: primary })).toMatchObject({
      status: "updated",
    });
    expect(
      await setTrendTermVisibility(db, admin, {
        termId: primary ?? 0,
        expectedVisible: true,
        visible: false,
        reason: REASON,
      }),
    ).toEqual({ status: "updated" });
    expect(
      await setTrendTermVisibility(db, admin, {
        termId: primary ?? 0,
        expectedVisible: true,
        visible: false,
        reason: REASON,
      }),
    ).toEqual({ status: "conflict" });
    expect(
      await setTrendTermVisibility(db, admin, {
        termId: hobby ?? 0,
        expectedVisible: true,
        visible: false,
        reason: REASON,
      }),
    ).toEqual({ status: "updated" });
    // mevcut gizli ana kategori kalir (degisiklik: yalniz tema eklenir)
    const cur = await currentShape(trendId);
    expect(cur.primaryTermId).toBe(primary);
    expect(
      await classify(trendId, cur, { ...cur, themeTermIds: await ids("sezonluk") }),
    ).toMatchObject({ status: "updated" });
    expect((await shape(trendId)).primary).toBe("moda-aksesuar");
    // gizli terim yeni atanamaz
    const next = await currentShape(trendId);
    expect(await classify(trendId, next, { ...next, secondaryTermIds: [hobby] })).toEqual({
      status: "invalid_terms",
      termIds: [hobby],
    });
    // listede gizli gorunur, sayilar dogru
    const listed = await listTrendTerms(db, admin, { kind: "category" });
    expect(listed.find((t) => t.slug === "moda-aksesuar")).toMatchObject({ isVisible: false });
    expect((listed.find((t) => t.slug === "moda-aksesuar")?.trendCount ?? 0) >= 1).toBe(true);
    for (const id of [primary, hobby])
      await setTrendTermVisibility(db, admin, {
        termId: id ?? 0,
        expectedVisible: false,
        visible: true,
        reason: REASON,
      });
  });

  it("siralama: tam permutasyon atomik yazilir (gizliler dahil), bayat/eksik liste reddedilir", async () => {
    const themes = await listTrendTerms(db, admin, { kind: "theme" });
    const order = themes.map((t) => t.id);
    const reversed = [...order].reverse();
    expect(
      await reorderTrendTerms(db, admin, {
        kind: "theme",
        orderedIds: order,
        expectedIds: order,
        reason: REASON,
      }),
    ).toEqual({ status: "unchanged" });
    expect(
      await reorderTrendTerms(db, admin, {
        kind: "theme",
        orderedIds: order.slice(1),
        expectedIds: order,
        reason: REASON,
      }),
    ).toEqual({ status: "invalid_set" });
    expect(
      await reorderTrendTerms(db, admin, {
        kind: "theme",
        orderedIds: [...order, 9_999_999],
        expectedIds: order,
        reason: REASON,
      }),
    ).toEqual({ status: "invalid_set" });
    expect(
      await reorderTrendTerms(db, admin, {
        kind: "theme",
        orderedIds: reversed,
        expectedIds: reversed,
        reason: REASON,
      }),
    ).toEqual({ status: "conflict" });
    expect(
      await reorderTrendTerms(db, admin, {
        kind: "theme",
        orderedIds: reversed,
        expectedIds: order,
        reason: REASON,
      }),
    ).toEqual({ status: "updated" });
    const after = await listTrendTerms(db, admin, { kind: "theme" });
    expect(after.map((t) => t.id)).toEqual(reversed);
    expect(after.map((t) => t.sortOrder)).toEqual(reversed.map((_, i) => (i + 1) * 10));
    // baska tur etkilenmedi
    const cats = await listTrendTerms(db, admin, { kind: "category" });
    expect(cats.slice(0, 3).map((t) => t.sortOrder)).toEqual([10, 20, 30]);
    await reorderTrendTerms(db, admin, {
      kind: "theme",
      orderedIds: order,
      expectedIds: reversed,
      reason: REASON,
    });
  });

  it("eszamanli olusturma ve siralama birbirini siralar; sira benzersiz ve bosluksuz kalir", async () => {
    const before = await listTrendTerms(db, admin, { kind: "theme" });
    const order = before.map((t) => t.id);
    const results = await Promise.all([
      createTrendTerm(db, admin, { kind: "theme", slug: "f2-es-1", label: "E1", reason: REASON }),
      createTrendTerm(db, admin, { kind: "theme", slug: "f2-es-2", label: "E2", reason: REASON }),
      reorderTrendTerms(db, admin, {
        kind: "theme",
        orderedIds: [...order].reverse(),
        expectedIds: order,
        reason: REASON,
      }),
    ]);
    expect(results.filter((r) => r.status === "created")).toHaveLength(2);
    const after = await listTrendTerms(db, admin, { kind: "theme" });
    expect(new Set(after.map((t) => t.sortOrder)).size).toBe(after.length);
    expect(after.every((t) => t.sortOrder > 0)).toBe(true);
  });
});

describe("koleksiyon siniflandirmasi", () => {
  it("ana + coklu ikincil (sinir yok) + coklu tema; eski kolon turetilir; editor sahiplenir", async () => {
    const trendId = await mk("moda", "evergreen");
    expect(await shape(trendId)).toMatchObject({
      primary: "moda-aksesuar",
      sources: ["legacy_sync"],
    });
    expect(await owned(trendId)).toBe(false);
    const secondary = await ids(
      "teknoloji-elektronik",
      "ev-yasam",
      "spor-outdoor",
      "hobi-eglence",
      "kitap-kirtasiye",
      "anne-bebek-cocuk",
      "otomobil-motosiklet",
      "evcil-hayvan",
      "yapi-market-bahce",
      "supermarket-gida",
      "guzellik-kisisel-bakim",
    );
    const [primary] = await ids("evcil-hayvan");
    const next = {
      primaryTermId: primary,
      secondaryTermIds: secondary.filter((id) => id !== primary),
      themeTermIds: await ids("ogrenci", "sezonluk"),
    };
    const result = await classify(trendId, await currentShape(trendId), next);
    expect(result).toEqual({ status: "updated", legacyCategory: "ogrenci" }); // evcil-hayvan eski modelde yok → ogrenci temasi
    const s = await shape(trendId);
    expect(s.primary).toBe("evcil-hayvan");
    expect(s.secondary).toHaveLength(10);
    expect(s.themes.sort()).toEqual(["ogrenci", "sezonluk"]);
    expect(s.sources).toEqual(["editor"]);
    expect(await owned(trendId)).toBe(true);
    expect(await category(trendId)).toBe("ogrenci");
    const log = (await audits("trend", trendId)).at(-1);
    expect(log).toMatchObject({ action: "trends.classify", reason: REASON });
    expect(log?.before).toMatchObject({ owned: false, category: "moda", primary: "moda-aksesuar" });
    expect(log?.after).toMatchObject({ owned: true, category: "ogrenci", primary: "evcil-hayvan" });
  });

  it("ikincil siralari ve tema sirasi korunur", async () => {
    const trendId = await mk();
    const [a, b, c] = await ids("hobi-eglence", "spor-outdoor", "ev-yasam");
    await classify(trendId, empty, {
      primaryTermId: null,
      secondaryTermIds: [c, a, b],
      themeTermIds: [],
    });
    expect((await shape(trendId)).secondary).toEqual(["ev-yasam", "hobi-eglence", "spor-outdoor"]);
    expect(
      await classify(trendId, await currentShape(trendId), {
        primaryTermId: null,
        secondaryTermIds: [c, a, b],
        themeTermIds: [],
      }),
    ).toEqual({ status: "unchanged" });
    expect(
      await classify(trendId, await currentShape(trendId), {
        primaryTermId: null,
        secondaryTermIds: [a, b, c],
        themeTermIds: [],
      }),
    ).toMatchObject({ status: "updated" });
  });

  it("ana kategori + Ogrenci temasi: eski kolon ana kategoriyi tasir; kayip denetimde 'beklenen kayip'", async () => {
    const trendId = await mk();
    const [primary] = await ids("moda-aksesuar");
    await classify(trendId, empty, {
      primaryTermId: primary,
      secondaryTermIds: [],
      themeTermIds: await ids("ogrenci"),
    });
    expect(await category(trendId)).toBe("moda");
    const report = await auditTrendClassificationEquivalence(db);
    expect(report.owned.expectedLosses.find((l) => l.trendId === trendId)?.codes).toEqual([
      "student_theme_hidden_by_primary",
    ]);
    expect(report.owned.drift.find((d) => d.trendId === trendId)).toBeUndefined();
  });

  it("bilincli bos liste de koleksiyonu editorun yapar (iliski degismese bile)", async () => {
    const noLinks = await mk("genel"); // genel: iliski yok
    expect(await shape(noLinks)).toMatchObject({ primary: null, themes: [], secondary: [] });
    expect(await owned(noLinks)).toBe(false);
    expect(await classify(noLinks, empty, empty)).toMatchObject({ status: "updated" });
    expect(await owned(noLinks)).toBe(true);
    expect(await classify(noLinks, empty, empty)).toEqual({ status: "unchanged" });

    // iliskili koleksiyon bos listeyle temizlenir; sonraki eski yazma geri getirmez
    const withLinks = await mk("moda", "seasonal");
    expect(await classify(withLinks, await currentShape(withLinks), empty)).toMatchObject({
      status: "updated",
      legacyCategory: "genel",
    });
    expect(await shape(withLinks)).toMatchObject({ primary: null, themes: [], secondary: [] });
    expect(await category(withLinks)).toBe("genel");
    const now = details("genel", "seasonal");
    // eski yol sahipli koleksiyonda kategori yazamaz; tur degisikligi iliskileri geri getirmez
    await expect(
      updateTrendDetails(db, admin, {
        trendId: withLinks,
        expected: now,
        next: { ...now, category: "moda" },
        reason: REASON,
      }),
    ).rejects.toThrow();
    await updateTrendDetails(db, admin, {
      trendId: withLinks,
      expected: now,
      next: { ...now, trendType: "evergreen" },
      reason: REASON,
    });
    expect(await shape(withLinks)).toMatchObject({ primary: null, themes: [] }); // senkronizasyon dokunmadi
    expect(await category(withLinks)).toBe("genel");
  });

  it("gecersiz terimler, cakisan/yinelenen atamalar ve bayat beklenen reddedilir; hicbir sey yazilmaz", async () => {
    const trendId = await mk("guzellik");
    const before = await shape(trendId);
    const [cat, theme] = await ids("ev-yasam", "sezonluk");
    expect(
      await classify(trendId, await currentShape(trendId), { ...empty, primaryTermId: theme }),
    ).toEqual({ status: "invalid_terms", termIds: [theme] }); // tema ana kategori olamaz
    expect(
      await classify(trendId, await currentShape(trendId), { ...empty, themeTermIds: [cat] }),
    ).toEqual({ status: "invalid_terms", termIds: [cat] });
    expect(
      await classify(trendId, await currentShape(trendId), {
        ...empty,
        secondaryTermIds: [9_999_999],
      }),
    ).toEqual({ status: "invalid_terms", termIds: [9_999_999] });
    await expect(
      classify(trendId, await currentShape(trendId), {
        primaryTermId: cat,
        secondaryTermIds: [cat],
        themeTermIds: [],
      }),
    ).rejects.toThrow();
    await expect(
      classify(trendId, await currentShape(trendId), { ...empty, secondaryTermIds: [cat, cat] }),
    ).rejects.toThrow();
    expect(await classify(trendId, empty, { ...empty, primaryTermId: cat })).toEqual({
      status: "conflict",
    }); // bayat: gercekte ana kategori var
    expect(await classify(9_999_999, empty, empty)).toEqual({ status: "not_found" });
    expect(await shape(trendId)).toEqual(before);
    expect(await owned(trendId)).toBe(false);
    expect(
      (await audits("trend", trendId)).filter((a) => a.action === "trends.classify"),
    ).toHaveLength(0);
  });

  it("denetim yazilamazsa (rollback) sahiplik, iliskiler ve eski kolon geri alinir", async () => {
    const trendId = await mk("guzellik");
    const before = await shape(trendId);
    const [cat] = await ids("ev-yasam");
    await expect(
      classify(trendId, await currentShape(trendId), { ...empty, primaryTermId: cat }, ghost),
    ).rejects.toThrow();
    expect(await shape(trendId)).toEqual(before);
    expect(await owned(trendId)).toBe(false);
    expect(await category(trendId)).toBe("guzellik");
  });

  it("eszamanli editor islemleri: ikisi ayni beklenenle gelirse biri yazar, digeri conflict", async () => {
    const trendId = await mk("moda");
    const expected = await currentShape(trendId);
    const [a, b] = await ids("ev-yasam", "guzellik-kisisel-bakim");
    const [r1, r2] = await Promise.all([
      classify(trendId, expected, { ...empty, primaryTermId: a }),
      classify(trendId, expected, { ...empty, primaryTermId: b }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual(["conflict", "updated"]);
    const winner = r1.status === "updated" ? "ev-yasam" : "guzellik-kisisel-bakim";
    expect((await shape(trendId)).primary).toBe(winner);
    expect(await category(trendId)).toBe(winner === "ev-yasam" ? "ev-yasam" : "guzellik");
  });

  it("editor islemi ile eski yazma yolu siralanir: kilit bekler, sonuc tutarli", async () => {
    const trendId = await mk("moda");
    const expected = await currentShape(trendId);
    const [a] = await ids("ev-yasam");
    // eski yazma kilidi tutar; editor islemi bekler
    const holder = await withOwnerClientHold(trendId);
    const editor = classify(trendId, expected, { ...empty, primaryTermId: a });
    expect(await pending(editor)).toBe(true);
    await holder.release(); // eski yazma (category = 'ogrenci') commit
    // editor, eski yazmanin urettigi durumu 'conflict' olarak gorur
    expect(await editor).toEqual({ status: "conflict" });
    expect((await shape(trendId)).themes).toEqual(["ogrenci"]);
    expect(await owned(trendId)).toBe(false);
  });
});

/** `trend` satirini eski yazmayla (category = ogrenci) kilitleyip commit'i elle birakir. */
async function withOwnerClientHold(trendId: number) {
  const { Client } = await import("pg");
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  await client.query("BEGIN");
  await client.query("UPDATE trend SET category = 'ogrenci' WHERE id = $1", [trendId]);
  return {
    release: async () => {
      await client.query("COMMIT");
      await client.end();
    },
  };
}

describe("koleksiyon olusturma (cift yazim)", () => {
  it("siniflandirma verilirse: eski kolon turetilir, details.category yok sayilir, sahiplik ve denetim", async () => {
    const [primary] = await ids("guzellik-kisisel-bakim");
    const trendId = await mk("moda", "evergreen", {
      primaryTermId: primary,
      secondaryTermIds: await ids("hobi-eglence"),
      themeTermIds: await ids("sezonluk"),
    });
    expect(await category(trendId)).toBe("guzellik");
    expect(await shape(trendId)).toEqual({
      primary: "guzellik-kisisel-bakim",
      secondary: ["hobi-eglence"],
      themes: ["sezonluk"],
      sources: ["editor"],
    });
    expect(await owned(trendId)).toBe(true);
    const log = await audits("trend", trendId);
    expect(log[0]?.action).toBe("trends.create");
    expect(log[0]?.after).toMatchObject({
      category: "guzellik",
      class_primary: "guzellik-kisisel-bakim",
      class_owned: true,
    });
  });

  it("bos siniflandirma: kategorisiz ve sahiplenilmis", async () => {
    const trendId = await mk("moda", "evergreen", empty);
    expect(await category(trendId)).toBe("genel");
    expect(await shape(trendId)).toMatchObject({ primary: null, themes: [], secondary: [] });
    expect(await owned(trendId)).toBe(true);
  });

  it("siniflandirma verilmezse eski yol: yalniz category; iliskileri senkronizasyon yazar; sahiplik yok", async () => {
    const trendId = await mk("ogrenci", "seasonal");
    expect(await shape(trendId)).toMatchObject({
      primary: null,
      themes: ["ogrenci", "sezonluk"],
      sources: ["legacy_sync"],
    });
    expect(await owned(trendId)).toBe(false);
  });

  it("gecersiz terim: olusturma tamamen geri alinir (satir, iliski, sahiplik, denetim yok)", async () => {
    const slug = `f2-gecersiz-${process.pid}`;
    await expect(
      createTrend(db, admin, {
        slug,
        details: details(),
        curation: "manual",
        reason: REASON,
        classification: { ...empty, primaryTermId: await termId("sezonluk") },
      }),
    ).rejects.toThrow();
    expect((await q("SELECT 1 FROM trend WHERE slug = $1", [slug])).length).toBe(0);
  });
});

describe("esdegerlik denetimi", () => {
  it("sapma, beklenen kayip ve sahiplenilmemisleri ayri raporlar; sapma yoksa clean", async () => {
    // temiz baslangic: bu dosyada olusturulan her sey tutarli
    const clean = await auditTrendClassificationEquivalence(db);
    expect(clean.clean).toBe(true);
    expect(clean.total).toBe(clean.unowned.count + clean.owned.count);
    expect(clean.unowned.count).toBeGreaterThan(0);
    expect(clean.owned.expectedLosses.length).toBeGreaterThan(0);

    // (1) sahipsiz sapma: sahip rolle elle iliski degisikligi (sahiplenme yok)
    const unownedDrift = await mk("moda");
    await q("DELETE FROM trend_term_link WHERE trend_id = $1", [unownedDrift]);
    // (2) sahipli sapma: devirden sonra eski yazma category'yi degistirir
    const ownedDrift = await mk("moda");
    await classify(ownedDrift, await currentShape(ownedDrift), {
      ...empty,
      primaryTermId: await termId("moda-aksesuar"),
    });
    // eski yol artik sahipli koleksiyonda kategori yazamaz; sapma yalniz sahip rolle (SQL) olusur
    await q("UPDATE trend SET category = 'guzellik' WHERE id = $1", [ownedDrift]);
    // (3) beklenen kayip: ikincil kategori
    const loss = await mk();
    await classify(loss, empty, { ...empty, secondaryTermIds: await ids("hobi-eglence") });

    const report = await auditTrendClassificationEquivalence(db);
    expect(report.clean).toBe(false);
    expect(report.unowned.drift.find((d) => d.trendId === unownedDrift)?.codes).toContain(
      "primary_mismatch",
    );
    expect(report.owned.drift.find((d) => d.trendId === ownedDrift)).toMatchObject({
      codes: ["category_projection_mismatch"],
      legacyCategory: "guzellik",
      projectedCategory: "moda",
    });
    expect(report.owned.expectedLosses.find((l) => l.trendId === loss)?.codes).toEqual([
      "secondary_categories",
    ]);
    // beklenen kayip sapma sayilmaz
    expect(report.owned.drift.find((d) => d.trendId === loss)).toBeUndefined();
    expect(report.unowned.drift.find((d) => d.trendId === loss)).toBeUndefined();
    // salt okunur: rapor hicbir seyi degistirmedi
    expect((await auditTrendClassificationEquivalence(db)).owned.drift).toEqual(report.owned.drift);
  });
});

describe("yonetim ekrani kaydi: ayrintilar + siniflandirma tek islemde (saveTrendEditor)", () => {
  const save = (
    trendId: number,
    expectedDetails: unknown,
    nextDetails: unknown,
    expectedClassification: unknown,
    nextClassification: unknown,
    actor = admin,
  ) =>
    saveTrendEditor(db, actor, {
      trendId,
      expectedDetails,
      nextDetails,
      expectedClassification,
      nextClassification,
      reason: REASON,
    });
  const title = async (id: number) =>
    (await q<{ title: string }>("SELECT title FROM trend WHERE id = $1", [id]))[0]?.title;

  it("ayrinti ve siniflandirma birlikte yazilir; eski kolon turetilir ve istemciden alinmaz; iki denetim satiri", async () => {
    const trendId = await mk("moda");
    const [primary] = await ids("guzellik-kisisel-bakim");
    const cur = details("moda");
    const result = await save(
      trendId,
      cur,
      { ...cur, title: "Yeni baslik", category: "ogrenci" }, // sahte kategori yok sayilir
      await currentShape(trendId),
      { ...empty, primaryTermId: primary, themeTermIds: await ids("sezonluk") },
    );
    expect(result).toEqual({
      status: "updated",
      detailsChanged: true,
      classificationChanged: true,
    });
    expect(await title(trendId)).toBe("Yeni baslik");
    expect(await category(trendId)).toBe("guzellik");
    expect(await shape(trendId)).toMatchObject({
      primary: "guzellik-kisisel-bakim",
      themes: ["sezonluk"],
      sources: ["editor"],
    });
    expect(await owned(trendId)).toBe(true);
    const actions = (await audits("trend", trendId)).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["trends.update", "trends.classify"]));
  });

  it("bayat ayrinti ya da bayat siniflandirma: conflict, hicbir sey yazilmaz", async () => {
    const trendId = await mk("moda");
    const cur = details("moda");
    const [a] = await ids("ev-yasam");
    const before = await shape(trendId);
    expect(
      await save(
        trendId,
        { ...cur, title: "Baska" },
        { ...cur, title: "X" },
        await currentShape(trendId),
        await currentShape(trendId),
      ),
    ).toEqual({ status: "conflict" });
    expect(
      await save(trendId, cur, { ...cur, title: "X" }, empty, { ...empty, primaryTermId: a }),
    ).toEqual({ status: "conflict" });
    expect(await title(trendId)).toBe("Test koleksiyonu");
    expect(await shape(trendId)).toEqual(before);
    expect(await owned(trendId)).toBe(false);
  });

  it("gecersiz/gizli terim: ayrinti degisikligi de geri alinir (kismi kayit yok)", async () => {
    const trendId = await mk("genel");
    const cur = details("genel");
    const [hidden] = await ids("evcil-hayvan");
    await setTrendTermVisibility(db, admin, {
      termId: hidden ?? 0,
      expectedVisible: true,
      visible: false,
      reason: REASON,
    });
    expect(
      await save(trendId, cur, { ...cur, title: "Kismi olmasin" }, empty, {
        ...empty,
        primaryTermId: hidden,
      }),
    ).toEqual({ status: "invalid_terms", termIds: [hidden] });
    expect(await title(trendId)).toBe("Test koleksiyonu");
    expect(await owned(trendId)).toBe(false);
    expect((await audits("trend", trendId)).map((a) => a.action)).toEqual(["trends.create"]);
    await setTrendTermVisibility(db, admin, {
      termId: hidden ?? 0,
      expectedVisible: false,
      visible: true,
      reason: REASON,
    });
  });

  it("denetim yazilamazsa ayrinti, iliski, sahiplik ve kolon birlikte geri alinir", async () => {
    const trendId = await mk("guzellik");
    const cur = details("guzellik");
    const [a] = await ids("ev-yasam");
    await expect(
      save(
        trendId,
        cur,
        { ...cur, title: "Geri alinacak" },
        await currentShape(trendId),
        { ...empty, primaryTermId: a },
        ghost,
      ),
    ).rejects.toThrow();
    expect(await title(trendId)).toBe("Test koleksiyonu");
    expect(await category(trendId)).toBe("guzellik");
    expect(await owned(trendId)).toBe(false);
    expect((await shape(trendId)).primary).toBe("guzellik-kisisel-bakim");
  });

  it("degisiklik yoksa unchanged ve sahiplenme olmaz; yalniz ayrinti degisince devralinir ve kaynak editor olur", async () => {
    const trendId = await mk("moda");
    const cur = details("moda");
    const same = await currentShape(trendId);
    expect(await save(trendId, cur, cur, same, same)).toEqual({ status: "unchanged" });
    expect(await owned(trendId)).toBe(false);
    expect(await save(trendId, cur, { ...cur, title: "Sadece baslik" }, same, same)).toMatchObject({
      status: "updated",
      detailsChanged: true,
      classificationChanged: false,
    });
    expect(await owned(trendId)).toBe(true);
    expect((await shape(trendId)).sources).toEqual(["editor"]);
    expect(await category(trendId)).toBe("moda");
  });

  it("Sezonluk bilincli secilmediyse tur sezonluga cevrilince geri eklenmez", async () => {
    const trendId = await mk("moda", "evergreen");
    const cur = details("moda", "evergreen");
    const same = await currentShape(trendId);
    expect(await save(trendId, cur, { ...cur, trendType: "seasonal" }, same, same)).toMatchObject({
      status: "updated",
    });
    expect((await shape(trendId)).themes).toEqual([]); // eski-yazma esleme sahiplenmis koleksiyonda calismaz
    // ve sonraki tur degisikligi de eklemez
    const cur2 = details("moda", "seasonal");
    expect(
      await save(
        trendId,
        cur2,
        {
          ...cur2,
          trendType: "campaign",
          // Kampanyada iki gun zorunlu (karar 0319); Istanbul gun sinirlari.
          activeFrom: "2026-10-31T21:00:00.000Z",
          activeUntil: "2026-11-12T21:00:00.000Z",
        },
        await currentShape(trendId),
        await currentShape(trendId),
      ),
    ).toMatchObject({ status: "updated" });
    expect((await shape(trendId)).themes).toEqual([]);
  });

  it("eski yalniz-ayrinti yolu sahipli koleksiyonda kategori degistiremez; sahipsizde calisir", async () => {
    const owner = await mk("moda");
    const cur = details("moda");
    await classify(owner, await currentShape(owner), {
      ...empty,
      primaryTermId: await termId("moda-aksesuar"),
    });
    await expect(
      updateTrendDetails(db, admin, {
        trendId: owner,
        expected: cur,
        next: { ...cur, category: "guzellik" },
        reason: REASON,
      }),
    ).rejects.toThrow();
    expect(await category(owner)).toBe("moda");
    const free = await mk("moda");
    expect(
      await updateTrendDetails(db, admin, {
        trendId: free,
        expected: cur,
        next: { ...cur, category: "guzellik" },
        reason: REASON,
      }),
    ).toEqual({ status: "updated" });
  });

  it("eszamanli iki kayit: biri yazar, digeri conflict; sonuc tutarli", async () => {
    const trendId = await mk("moda");
    const cur = details("moda");
    const same = await currentShape(trendId);
    const [a, b] = await ids("ev-yasam", "spor-outdoor");
    const [r1, r2] = await Promise.all([
      save(trendId, cur, { ...cur, title: "Yazar 1" }, same, { ...empty, primaryTermId: a }),
      save(trendId, cur, { ...cur, title: "Yazar 2" }, same, { ...empty, primaryTermId: b }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual(["conflict", "updated"]);
    const winner = r1.status === "updated" ? ["Yazar 1", "ev-yasam"] : ["Yazar 2", "spor-outdoor"];
    expect([await title(trendId), (await shape(trendId)).primary]).toEqual(winner);
  });

  it("siniflandirma listesi: durum, kaynak ve etiketler; denetim sarmalayicisi yetkiyi ister", async () => {
    const a = await mk("genel"); // kategorisiz, sahipsiz
    const b = await mk("genel");
    await classify(b, empty, { ...empty, secondaryTermIds: await ids("hobi-eglence") }); // yalniz ikincil, editor
    const c = await mk("guzellik"); // ana, sahipsiz
    const list = new Map((await listTrendClassifications(db, admin)).map((x) => [x.trendId, x]));
    expect(list.get(a)).toMatchObject({ state: "uncategorized", owned: false, primaryLabel: null });
    expect(list.get(b)).toMatchObject({
      state: "secondary_only",
      owned: true,
      secondaryLabels: ["Hobi & Eğlence"],
    });
    expect(list.get(c)).toMatchObject({
      state: "primary",
      owned: false,
      primaryLabel: "Güzellik & Kişisel Bakım",
    });
    await expect(listTrendClassifications(db, plain)).rejects.toThrow();
    await expect(getTrendEquivalenceReport(db, plain)).rejects.toThrow();
    expect((await getTrendEquivalenceReport(db, admin)).total).toBeGreaterThan(0);
  });
});

describe("tema tekilleştirme önceliği (dedupe_rank, 0152/0153)", () => {
  const rankOf = async (slug: string) =>
    Number(
      (await q<{ r: number }>("SELECT dedupe_rank r FROM trend_term WHERE slug = $1", [slug]))[0]
        ?.r,
    );
  const sortOf = async (slug: string) =>
    Number(
      (await q<{ s: number }>("SELECT sort_order s FROM trend_term WHERE slug = $1", [slug]))[0]?.s,
    );
  const migration = (name: string) =>
    readFileSync(join(import.meta.dirname, `../../../db/migrations/${name}`), "utf8");

  it("başlangıç verisi: ogrenci=10, diğer tüm terimler 100; sort_order değişmedi", async () => {
    expect(await rankOf("ogrenci")).toBe(10);
    expect(await rankOf("sezonluk")).toBe(100);
    const others = await q<{ n: string }>(
      "SELECT count(*) n FROM trend_term WHERE slug <> 'ogrenci' AND dedupe_rank <> 100",
    );
    expect(others[0]?.n).toBe("0");
    expect(await sortOf("sezonluk")).toBeLessThan(await sortOf("ogrenci")); // sayfa sırası: Sezonluk önce
    const themes = await listTrendTerms(db, admin, { kind: "theme" });
    expect(themes.find((t) => t.slug === "ogrenci")?.dedupeRank).toBe(10);
  });

  it("0152 ve 0153 tekrar çalıştırılabilir; editörün değişikliğini ezmez", async () => {
    const t = (await termId("ogrenci")) as number;
    expect(
      await setTrendTermPriority(db, admin, {
        termId: t,
        expectedRank: 10,
        rank: 100,
        reason: REASON,
      }),
    ).toEqual({ status: "updated" });
    // editör öğrenciyi bilinçli 100'e getirdi (denetimde kayıt var): yeniden çalışma 10'a ÇEVİRMEZ
    await withOwnerClient(async (c) => {
      await c.query(migration("0152_trend_term_dedupe_rank.sql"));
      await c.query(migration("0153_trend_term_dedupe_rank_seed.sql"));
    });
    expect(await rankOf("ogrenci")).toBe(100);
    expect(
      await setTrendTermPriority(db, admin, {
        termId: t,
        expectedRank: 100,
        rank: 40,
        reason: REASON,
      }),
    ).toEqual({ status: "updated" });
    await withOwnerClient((c) => c.query(migration("0153_trend_term_dedupe_rank_seed.sql")));
    expect(await rankOf("ogrenci")).toBe(40);
    // denetim kaydı yoksa (ilk kurulum) ve değer hâlâ varsayılansa tohum uygulanır
    await q("UPDATE trend_term SET dedupe_rank = 100 WHERE id = $1", [t]);
    await q(
      "DELETE FROM admin_audit_event WHERE action = 'trend_terms.priority' AND target_id = $1",
      [String(t)],
    );
    await withOwnerClient((c) => c.query(migration("0153_trend_term_dedupe_rank_seed.sql")));
    expect(await rankOf("ogrenci")).toBe(10);
  });

  it("öncelik yazılır; sort_order ve diğer alanlar değişmez; denetim satırı; bayat/aynı/yok/kategori/geçersiz", async () => {
    const sez = (await termId("sezonluk")) as number;
    const sortBefore = await sortOf("sezonluk");
    expect(
      await setTrendTermPriority(db, admin, {
        termId: sez,
        expectedRank: 100,
        rank: 5,
        reason: REASON,
      }),
    ).toEqual({ status: "updated" });
    expect(await rankOf("sezonluk")).toBe(5);
    expect(await sortOf("sezonluk")).toBe(sortBefore);
    const log = (await audits("trend_term", sez)).at(-1);
    expect(log).toMatchObject({
      action: "trend_terms.priority",
      before: { dedupeRank: 100 },
      after: { dedupeRank: 5 },
      reason: REASON,
    });
    expect(
      await setTrendTermPriority(db, admin, {
        termId: sez,
        expectedRank: 5,
        rank: 5,
        reason: REASON,
      }),
    ).toEqual({ status: "unchanged" });
    expect(
      await setTrendTermPriority(db, admin, {
        termId: sez,
        expectedRank: 100,
        rank: 7,
        reason: REASON,
      }),
    ).toEqual({ status: "conflict" });
    expect(
      await setTrendTermPriority(db, admin, {
        termId: 9_999_999,
        expectedRank: 100,
        rank: 7,
        reason: REASON,
      }),
    ).toEqual({ status: "not_found" });
    const cat = (await termId("ev-yasam")) as number;
    await expect(
      setTrendTermPriority(db, admin, { termId: cat, expectedRank: 100, rank: 7, reason: REASON }),
    ).rejects.toThrow();
    for (const bad of [-1, 1.5, 10_000, Number.NaN, "5", null]) {
      await expect(
        setTrendTermPriority(db, admin, {
          termId: sez,
          expectedRank: 5,
          rank: bad,
          reason: REASON,
        }),
      ).rejects.toThrow();
    }
    await expect(
      setTrendTermPriority(db, plain, { termId: sez, expectedRank: 5, rank: 6, reason: REASON }),
    ).rejects.toThrow();
    expect(await rankOf("sezonluk")).toBe(5);
    await setTrendTermPriority(db, admin, {
      termId: sez,
      expectedRank: 5,
      rank: 100,
      reason: REASON,
    });
  });

  it("denetim yazılamazsa öncelik geri alınır (rollback)", async () => {
    const sez = (await termId("sezonluk")) as number;
    await expect(
      setTrendTermPriority(db, ghost, { termId: sez, expectedRank: 100, rank: 3, reason: REASON }),
    ).rejects.toThrow();
    expect(await rankOf("sezonluk")).toBe(100);
  });

  it("eşzamanlı iki düzenleme: biri yazar, diğeri conflict", async () => {
    const sez = (await termId("sezonluk")) as number;
    const [a, b] = await Promise.all([
      setTrendTermPriority(db, admin, { termId: sez, expectedRank: 100, rank: 20, reason: REASON }),
      setTrendTermPriority(db, admin, { termId: sez, expectedRank: 100, rank: 30, reason: REASON }),
    ]);
    expect([a.status, b.status].sort()).toEqual(["conflict", "updated"]);
    expect([20, 30]).toContain(await rankOf("sezonluk"));
    await q("UPDATE trend_term SET dedupe_rank = 100 WHERE slug = 'sezonluk'");
  });

  it("veritabanı: CHECK negatifi reddeder; arilla_app yalnız dedupe_rank'i güncelleyebilir, sınır ihlali CHECK'e takılır", async () => {
    expect(await q("SELECT 1")).toHaveLength(1);
    await withOwnerClient(async (c) => {
      await c.query("BEGIN");
      let code: string | undefined;
      try {
        await c.query("UPDATE trend_term SET dedupe_rank = -1 WHERE slug = 'sezonluk'");
      } catch (error) {
        code = (error as { code?: string }).code;
      }
      await c.query("ROLLBACK");
      expect(code).toBe("23514");
      const priv = await c.query(
        `SELECT has_column_privilege('arilla_app','trend_term','dedupe_rank','UPDATE') AS rank_upd,
                has_column_privilege('arilla_app','trend_term','slug','UPDATE') AS slug_upd,
                has_column_privilege('arilla_app','trend_term','kind','UPDATE') AS kind_upd`,
      );
      expect(priv.rows[0]).toEqual({ rank_upd: true, slug_upd: false, kind_upd: false });
    });
  });
});

describe("tema açıklaması (description, 0154/0155)", () => {
  const descOf = async (slug: string) =>
    (
      await q<{ d: string | null }>("SELECT description d FROM trend_term WHERE slug = $1", [slug])
    )[0]?.d ?? null;
  const migration = (name: string) =>
    readFileSync(join(import.meta.dirname, `../../../db/migrations/${name}`), "utf8");
  const set = (termId: number, expectedDescription: unknown, description: unknown, actor = admin) =>
    setTrendTermDescription(db, actor, {
      termId,
      expectedDescription,
      description,
      reason: REASON,
    });

  it("başlangıç verisi: Sezonluk ve Öğrenci açıklamaları aktarıldı; diğer terimler açıklamasız", async () => {
    expect(await descOf("sezonluk")).toBe("Mevsime ve döneme göre seçilmiş koleksiyonlar.");
    expect(await descOf("ogrenci")).toBe("Kampüse, yurda ve yeni döneme hazırlık.");
    const others = await q<{ n: string }>(
      "SELECT count(*) n FROM trend_term WHERE description IS NOT NULL AND slug NOT IN ('sezonluk','ogrenci')",
    );
    expect(others[0]?.n).toBe("0");
    const themes = await listTrendTerms(db, admin, { kind: "theme" });
    expect(themes.find((t) => t.slug === "ogrenci")?.description).toBe(
      "Kampüse, yurda ve yeni döneme hazırlık.",
    );
  });

  it("0154/0155 tekrar çalışır; editörün değişikliğini ezmez, bilinçli kaldırmayı geri getirmez", async () => {
    const t = await termId("ogrenci");
    expect(await set(t, "Kampüse, yurda ve yeni döneme hazırlık.", "  Yeni   açıklama  ")).toEqual({
      status: "updated",
    });
    expect(await descOf("ogrenci")).toBe("Yeni açıklama"); // kırpıldı, tek satıra indi
    await withOwnerClient(async (c) => {
      await c.query(migration("0154_trend_term_description.sql"));
      await c.query(migration("0155_trend_term_description_seed.sql"));
    });
    expect(await descOf("ogrenci")).toBe("Yeni açıklama");
    // bilinçli kaldırma: NULL + denetim kaydı var → tohum geri getirmez
    expect(await set(t, "Yeni açıklama", "   ")).toEqual({ status: "updated" });
    expect(await descOf("ogrenci")).toBeNull();
    await withOwnerClient((c) => c.query(migration("0155_trend_term_description_seed.sql")));
    expect(await descOf("ogrenci")).toBeNull();
    // ilk kurulum (denetim kaydı yok, NULL) → tohum uygulanır
    await q(
      "DELETE FROM admin_audit_event WHERE action = 'trend_terms.description' AND target_id = $1",
      [String(t)],
    );
    await withOwnerClient((c) => c.query(migration("0155_trend_term_description_seed.sql")));
    expect(await descOf("ogrenci")).toBe("Kampüse, yurda ve yeni döneme hazırlık.");
  });

  it("servis: boş → NULL, aynı/bayat/yok/kategori/geçersiz/yetki, denetim satırı", async () => {
    const t = await termId("sezonluk");
    const current = await descOf("sezonluk");
    expect(await set(t, current, current)).toEqual({ status: "unchanged" });
    expect(await set(t, "bayat", "x")).toEqual({ status: "conflict" });
    expect(await set(9_999_999, null, "x")).toEqual({ status: "not_found" });
    await expect(set(await termId("ev-yasam"), null, "x")).rejects.toThrow();
    await expect(set(t, current, "a".repeat(201))).rejects.toThrow();
    await expect(set(t, current, 5)).rejects.toThrow();
    await expect(set(t, current, "x", plain)).rejects.toThrow();
    expect(await set(t, current, "")).toEqual({ status: "updated" });
    expect(await descOf("sezonluk")).toBeNull();
    expect(await set(t, "", "a".repeat(200))).toEqual({ status: "updated" }); // "" beklenen = yoktu
    expect(await descOf("sezonluk")).toBe("a".repeat(200));
    const log = (await audits("trend_term", t)).at(-1);
    expect(log).toMatchObject({
      action: "trend_terms.description",
      before: { description: null },
      after: { description: "a".repeat(200) },
      reason: REASON,
    });
    await set(t, "a".repeat(200), current);
  });

  it("oluşturma: tema açıklamayla oluşturulur (denetimde); kategori açıklama kabul etmez; boş → NULL", async () => {
    const slug = `desc-${process.pid}-th`;
    const r = await createTrendTerm(db, admin, {
      kind: "theme",
      slug,
      label: "Açıklamalı",
      description: "  Kısa metin ",
      reason: REASON,
    });
    expect(r.status).toBe("created");
    expect(await descOf(slug)).toBe("Kısa metin");
    const blank = await createTrendTerm(db, admin, {
      kind: "theme",
      slug: `${slug}2`,
      label: "Boş",
      description: "   ",
      reason: REASON,
    });
    expect(blank.status).toBe("created");
    expect(await descOf(`${slug}2`)).toBeNull();
    await expect(
      createTrendTerm(db, admin, {
        kind: "category",
        slug: `${slug}3`,
        label: "K",
        description: "x",
        reason: REASON,
      }),
    ).rejects.toThrow();
    await expect(
      createTrendTerm(db, admin, {
        kind: "theme",
        slug: `${slug}4`,
        label: "U",
        description: "a".repeat(201),
        reason: REASON,
      }),
    ).rejects.toThrow();
  });

  it("denetim yazılamazsa açıklama geri alınır; eşzamanlı iki düzenleme: biri yazar, diğeri conflict", async () => {
    const t = await termId("ogrenci");
    const before = await descOf("ogrenci");
    await expect(set(t, before, "geri alinmali", ghost)).rejects.toThrow();
    expect(await descOf("ogrenci")).toBe(before);
    const [a, b] = await Promise.all([set(t, before, "A"), set(t, before, "B")]);
    expect([a.status, b.status].sort()).toEqual(["conflict", "updated"]);
    await set(t, await descOf("ogrenci"), before);
  });

  it("veritabanı: CHECK boş/kırpılmamış/201 karakteri reddeder; arilla_app yalnız description'ı güncelleyebilir", async () => {
    await withOwnerClient(async (c) => {
      for (const bad of ["", " x", "x ", "a".repeat(201)]) {
        await c.query("BEGIN");
        let code: string | undefined;
        try {
          await c.query("UPDATE trend_term SET description = $1 WHERE slug = 'sezonluk'", [bad]);
        } catch (error) {
          code = (error as { code?: string }).code;
        }
        await c.query("ROLLBACK");
        expect(code).toBe("23514");
      }
      const priv = await c.query(
        `SELECT has_column_privilege('arilla_app','trend_term','description','UPDATE') AS d,
                has_column_privilege('arilla_app','trend_term','slug','UPDATE') AS s`,
      );
      expect(priv.rows[0]).toEqual({ d: true, s: false });
    });
  });
});

describe("bilinçli kategorisiz koleksiyon ve eşdeğerlik denetimi (teşhis)", () => {
  it("uygulama yolu: sınıflandırmayı boşaltmak sahiplenir, category genel olur; sapma DEĞİL", async () => {
    const id = await mk("moda"); // eski sütundan primary moda-aksesuar
    expect((await shape(id)).primary).toBe("moda-aksesuar");
    expect(await classify(id, await currentShape(id), empty)).toMatchObject({ status: "updated" });
    expect(await owned(id)).toBe(true);
    expect(await category(id)).toBe("genel");
    const report = await auditTrendClassificationEquivalence(db);
    expect(report.owned.drift.map((d) => d.trendId)).not.toContain(id);
    expect(report.unowned.drift.map((d) => d.trendId)).not.toContain(id);
  });

  it("fixture yolu: ham SQL ile ilişkileri silmek sahiplenmez (tetikleyici yalnız uygulama rolünde) → category=moda ile primary_mismatch", async () => {
    const id = await mk("moda");
    await q("DELETE FROM trend_term_link WHERE trend_id = $1", [id]); // sahip rolü: sahiplenme tetiklenmez
    expect(await owned(id)).toBe(false);
    const drift = (await auditTrendClassificationEquivalence(db)).unowned.drift.find(
      (d) => d.trendId === id,
    );
    expect(drift?.codes).toEqual(["primary_mismatch"]);
    expect(drift).toMatchObject({ legacyCategory: "moda", projectedCategory: "genel" });
  });
});
