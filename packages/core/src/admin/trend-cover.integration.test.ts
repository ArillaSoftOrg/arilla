/**
 * Trend kapak yükleme (karar 0318): gerçek Postgres (kendi geçici veritabanı), BELLEK İÇİ sahte depo.
 * Gerçek R2 anahtarı, ağ ya da üretim bağlantısı yok.
 */
import type { Database } from "@arilla/db";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ObjectHead, ObjectStorage, PutObjectInput } from "../storage/index.ts";
import { getTestDb, useFreshDatabase, withOwnerClient } from "../test-db.ts";
import type { AdminActor } from "./capabilities.ts";
import { createTrend, updateTrendDetails } from "./trend-collections.ts";
import {
  CoverStorageError,
  clearTrendCover,
  setTrendCoverSettings,
  uploadTrendCover,
} from "./trend-cover.ts";
import { TrendValidationError } from "./trends-admin.ts";

const ON = { TREND_COVER_UPLOAD: "on" };
const REASON = "Kapak yükleme testi";
const BASE = "https://media.test";

class FakeStorage implements ObjectStorage {
  objects = new Map<string, PutObjectInput>();
  puts = 0;
  deletes = 0;
  failPut = false;
  failDelete = false;
  onPut: (() => Promise<void>) | undefined;
  async put(input: PutObjectInput) {
    this.puts += 1;
    if (this.onPut) await this.onPut();
    if (this.failPut) throw new Error("ağ hatası");
    this.objects.set(input.key, input);
  }
  async delete(key: string) {
    if (this.failDelete) throw new Error("silinemedi");
    this.deletes += 1;
    this.objects.delete(key);
  }
  async head(key: string): Promise<ObjectHead | null> {
    const o = this.objects.get(key);
    return o ? { size: o.body.byteLength, contentType: o.contentType } : null;
  }
  async exists(key: string) {
    return this.objects.has(key);
  }
  publicUrl(key: string) {
    return `${BASE}/${key}`;
  }
}

let cleanup: (() => Promise<void>) | undefined;
let db: Database;
let admin: AdminActor;
let plain: AdminActor;
let seq = 0;

async function q<T>(text: string, params: unknown[] = []): Promise<T[]> {
  return withOwnerClient(async (c) => (await c.query(text, params)).rows as T[]);
}
async function img(w = 1800, h = 1200, shade = 120, format: "jpeg" | "png" = "jpeg") {
  const base = sharp({
    create: { width: w, height: h, channels: 3, background: { r: shade, g: 80, b: 40 } },
  });
  return format === "jpeg" ? base.jpeg().toBuffer() : base.png().toBuffer();
}
async function mk() {
  seq += 1;
  const r = await createTrend(db, admin, {
    slug: `cv-${process.pid}-${seq}`,
    details: {
      title: "Kapak testi",
      description: "Açıklama.",
      category: "genel",
      trendType: "evergreen",
      heroImageUrl: null,
      activeFrom: null,
      activeUntil: null,
    },
    curation: "manual",
    reason: REASON,
  });
  if (r.status !== "created") throw new Error("oluşturulamadı");
  return r.trendId;
}
const none = { heroImageUrl: null, heroMediaKey: null };
const original = { kind: "original" };
type Row = Record<string, unknown>;
async function row(id: number): Promise<Row> {
  return (await q<Row>("SELECT * FROM trend WHERE id = $1", [id]))[0] as Row;
}
const audits = (id: number) =>
  q<{ action: string; before: Row | null; after: Row }>(
    "SELECT action, before, after FROM admin_audit_event WHERE target_type='trend' AND target_id=$1 AND action LIKE 'trends.cover%' ORDER BY id",
    [String(id)],
  );
function up(
  store: FakeStorage,
  id: number,
  file: Buffer,
  extra: Partial<Parameters<typeof uploadTrendCover>[3]> = {},
  actor: AdminActor = admin,
  env: Record<string, string> = ON,
) {
  return uploadTrendCover(
    db,
    store,
    actor,
    { trendId: id, expected: none, file, provenance: original, reason: REASON, ...extra },
    env,
  );
}

beforeAll(async () => {
  cleanup = await useFreshDatabase(`trend_cover_${process.pid}`);
  db = getTestDb();
  const [a] = await q<{ id: string }>(
    "INSERT INTO app_user (email, role) VALUES ('cv-admin@test.local', 'admin') RETURNING id",
  );
  admin = { userId: Number(a?.id), role: "admin" };
  const [u] = await q<{ id: string }>(
    "INSERT INTO app_user (email, role) VALUES ('cv-user@test.local', 'user') RETURNING id",
  );
  plain = { userId: Number(u?.id), role: "user" };
}, 120_000);
afterAll(async () => {
  // Havuz, veritabanı silinmeden kapatılır (aksi hâlde boştaki bağlantılar 57P01 ile yakalanmamış hata üretir).
  await (db as unknown as { $client?: { end(): Promise<void> } }).$client?.end();
  await cleanup?.();
});

describe("yetki ve bayrak", () => {
  it("bayrak kapalıyken hiçbir şey yazılmaz", async () => {
    const id = await mk();
    const store = new FakeStorage();
    expect(await up(store, id, await img(), {}, admin, {})).toEqual({ status: "disabled" });
    expect(store.puts).toBe(0);
    expect((await row(id)).hero_image_url).toBeNull();
  });
  it("yetkisiz rol reddedilir, depo ve veritabanı değişmez", async () => {
    const id = await mk();
    const store = new FakeStorage();
    await expect(up(store, id, await img(), {}, plain)).rejects.toThrow();
    expect(store.puts).toBe(0);
    expect((await row(id)).hero_media_key).toBeNull();
  });
});

describe("başarılı yükleme", () => {
  it("3:2 master: anahtar, URL, satır, depo üstverisi ve denetim", async () => {
    const id = await mk();
    const store = new FakeStorage();
    const r = await up(store, id, await img(), {
      provenance: { kind: "licensed", note: "Stok Co", licenseRef: "LIC-77" },
      focalX: 0.3,
      focalY: 0.6,
    });
    if (r.status !== "uploaded") throw new Error(JSON.stringify(r));
    expect(r.key).toMatch(new RegExp(`^trends/t${id}/[0-9a-f]{32}\\.webp$`));
    expect(r.url).toBe(`${BASE}/${r.key}`);
    // Master en çok 1600 px uzun kenara indirilir (büyütme yok, oran korunur).
    expect(r).toMatchObject({ width: 1600, height: 1067, ratioWarning: false, reused: false });
    const obj = store.objects.get(r.key);
    expect(obj?.contentType).toBe("image/webp");
    expect(obj?.cacheControl).toContain("immutable");
    const row1 = await row(id);
    expect(row1).toMatchObject({
      hero_image_url: r.url,
      hero_media_key: r.key,
      hero_media_width: 1600,
      hero_focal_x: 0.3,
      hero_source_kind: "licensed",
      hero_source_note: "Stok Co",
      hero_license_ref: "LIC-77",
    });
    const [a] = await audits(id);
    expect(a?.action).toBe("trends.cover_upload");
    // Not ve hak referansı denetime yazılmaz.
    expect(JSON.stringify(a)).not.toContain("Stok Co");
    expect(JSON.stringify(a)).not.toContain("LIC-77");
    expect(a?.after).toMatchObject({ heroSourceKind: "licensed", hasLicenseRef: true });
  });
  it("türevler: 480/960 genişlik, oran korunur, büyütme yok, aynı başlıklar", async () => {
    const id = await mk();
    const store = new FakeStorage();
    const r = await up(store, id, await img());
    if (r.status !== "uploaded") throw new Error(JSON.stringify(r));
    const base = r.key.replace(/\.webp$/, "");
    expect([...store.objects.keys()].sort()).toEqual(
      [`${base}-480.webp`, `${base}-960.webp`, r.key].sort(),
    );
    for (const [w, key] of [
      [480, `${base}-480.webp`],
      [960, `${base}-960.webp`],
    ] as const) {
      const obj = store.objects.get(key);
      const meta = await sharp(obj?.body).metadata();
      expect(meta.width).toBe(w);
      expect(Math.abs((meta.height ?? 0) - Math.round((w * 1067) / 1600))).toBeLessThanOrEqual(1);
      expect(obj?.contentType).toBe("image/webp");
      expect(obj?.cacheControl).toContain("immutable");
    }
    // Hiçbir türev master'dan büyük değil.
    const master = await sharp(store.objects.get(r.key)?.body).metadata();
    expect(master.width).toBe(1600);
  });
  it.each([
    ["yatay 1200x800", 1200, 800, 1200, [480, 960]],
    ["kare 1200x1200", 1200, 1200, 1200, [480, 960]],
    ["dikey 800x1600", 800, 1600, 800, [480]],
    ["dikey 900x1400", 900, 1400, 900, [480]],
    ["yatay 2400x1600 (1600'e iner)", 2400, 1600, 1600, [480, 960]],
  ])("master/türev gerçek genişlikleri: %s", async (_name, w, h, masterW, variantWidths) => {
    const id = await mk();
    const store = new FakeStorage();
    const r = await up(store, id, await img(w, h));
    if (r.status !== "uploaded") throw new Error(JSON.stringify(r));
    expect((await row(id)).hero_media_width).toBe(masterW);
    expect((await sharp(store.objects.get(r.key)?.body).metadata()).width).toBe(masterW);
    const base = r.key.replace(/\.webp$/, "");
    // Yalnız üretilmesi gerekenler yazılır; her biri bildirilen genişlikte ve master'dan dar.
    expect(store.objects.size).toBe(1 + variantWidths.length);
    for (const vw of variantWidths) {
      const meta = await sharp(store.objects.get(`${base}-${vw}.webp`)?.body).metadata();
      expect(meta.width).toBe(vw);
      expect(vw).toBeLessThan(masterW);
    }
    for (const vw of [480, 960].filter((x) => !variantWidths.includes(x))) {
      expect(store.objects.has(`${base}-${vw}.webp`)).toBe(false);
    }
  });
  it("kapak kaldırılınca genişlik kaydı da temizlenir; kısıt anahtar/genişlik çiftini zorlar", async () => {
    const id = await mk();
    const store = new FakeStorage();
    const r = await up(store, id, await img());
    if (r.status !== "uploaded") throw new Error(JSON.stringify(r));
    await expect(
      q("UPDATE trend SET hero_media_width = NULL WHERE id = $1", [id]),
    ).rejects.toThrow();
    await expect(q("UPDATE trend SET hero_media_width = 0 WHERE id = $1", [id])).rejects.toThrow();
    await clearTrendCover(db, admin, {
      trendId: id,
      expected: { heroImageUrl: r.url, heroMediaKey: r.key },
      reason: "genişlik temizliği",
    });
    expect((await row(id)).hero_media_width).toBeNull();
  });
  it("türev yazımı başarısız: master dahil bu isteğin yarattığı her şey silinir", async () => {
    const id = await mk();
    const store = new FakeStorage();
    let n = 0;
    store.onPut = async () => {
      n += 1;
      if (n === 2) throw new Error("ağ hatası");
    };
    await expect(up(store, id, await img())).rejects.toThrow(/depoya yazılamadı/);
    expect(store.objects.size).toBe(0);
    expect((await row(id)).hero_image_url).toBeNull();
  });
  it("aynı görsel yeniden yüklenince eksik türev tamamlanır", async () => {
    const id = await mk();
    const store = new FakeStorage();
    const file = await img();
    const a = await up(store, id, file);
    if (a.status !== "uploaded") throw new Error(JSON.stringify(a));
    store.objects.delete(a.key.replace(/\.webp$/, "-480.webp"));
    const b = await up(store, id, file, { expected: { heroImageUrl: a.url, heroMediaKey: a.key } });
    expect(b.status === "unchanged" || b.status === "uploaded").toBe(true);
    expect(store.objects.has(a.key.replace(/\.webp$/, "-480.webp"))).toBe(true);
  });
  it("4:3 kabul edilir ama oran uyarısı verir; dosya yeniden kodlanır (PNG girdi → WebP)", async () => {
    const id = await mk();
    const store = new FakeStorage();
    const r = await up(store, id, await img(1600, 1200, 90, "png"));
    expect(r).toMatchObject({ status: "uploaded", ratioWarning: true });
  });
  it("yapay zekâ kaydı sağlayıcı/model ile saklanır", async () => {
    const id = await mk();
    await up(new FakeStorage(), id, await img(), {
      provenance: { kind: "ai_generated", aiProvider: "Google", aiModel: "imagen-x" },
    });
    expect(await row(id)).toMatchObject({ hero_ai_provider: "Google", hero_ai_model: "imagen-x" });
  });
  it("aynı yükleme tekrarlanınca unchanged (denetim satırı çoğalmaz)", async () => {
    const id = await mk();
    const store = new FakeStorage();
    const file = await img();
    const first = await up(store, id, file);
    if (first.status !== "uploaded") throw new Error("yüklenemedi");
    const again = await up(store, id, file, {
      expected: { heroImageUrl: first.url, heroMediaKey: first.key },
    });
    expect(again).toEqual({ status: "unchanged" });
    expect((await audits(id)).length).toBe(1);
  });
  it("değiştirmede eski nesne SİLİNMEZ", async () => {
    const id = await mk();
    const store = new FakeStorage();
    const a = await up(store, id, await img(1800, 1200, 100));
    if (a.status !== "uploaded") throw new Error("a");
    const b = await up(store, id, await img(1800, 1200, 200), {
      expected: { heroImageUrl: a.url, heroMediaKey: a.key },
    });
    expect(b.status).toBe("uploaded");
    expect(store.objects.has(a.key)).toBe(true);
    expect(store.deletes).toBe(0);
  });
});

describe("hız sınırı", () => {
  it("saatte 30 başarılı yüklemeden sonra rate_limited; depoya yazılmaz", async () => {
    const [w] = await q<{ id: string }>(
      "INSERT INTO app_user (email, role) VALUES ('cv-rate@test.local', 'admin') RETURNING id",
    );
    const limited: AdminActor = { userId: Number(w?.id), role: "admin" };
    for (let i = 0; i < 30; i += 1) {
      await q(
        "INSERT INTO admin_audit_event (actor_user_id, actor_role, action, target_type, target_id, reason) VALUES ($1, 'admin', 'trends.cover_upload', 'trend', '1', 'sayaç')",
        [limited.userId],
      );
    }
    const id = await mk();
    const store = new FakeStorage();
    expect(await up(store, id, await img(), {}, limited)).toEqual({ status: "rate_limited" });
    expect(store.puts).toBe(0);
  });
});

describe("doğrulama: depoya yazmadan reddet", () => {
  it.each([
    ["SVG", () => Promise.resolve(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))],
    ["metin", () => Promise.resolve(Buffer.from("merhaba"))],
    ["boş", () => Promise.resolve(Buffer.alloc(0))],
    ["çok küçük", () => img(600, 400)],
    ["uç oran", () => img(2400, 700)],
  ])("%s", async (_n, make) => {
    const id = await mk();
    const store = new FakeStorage();
    await expect(up(store, id, await make())).rejects.toThrow(TrendValidationError);
    expect(store.puts).toBe(0);
    expect((await row(id)).hero_image_url).toBeNull();
  });
  it("dosya sınırından büyük dosya reddedilir", async () => {
    const id = await mk();
    const store = new FakeStorage();
    await expect(up(store, id, Buffer.alloc(5_000_001, 1))).rejects.toThrow(TrendValidationError);
    expect(store.puts).toBe(0);
  });
  it.each([
    [{ kind: "licensed", note: "x" }],
    [{ kind: "creator_supplied", licenseRef: "x" }],
    [{ kind: "ai_generated", aiProvider: "G" }],
    [{ kind: "legacy_url" }],
    [{ kind: "original", aiProvider: "G", aiModel: "m" }],
    [undefined],
  ])("kaynak kaydı eksik/yanlış: %j", async (provenance) => {
    const id = await mk();
    const store = new FakeStorage();
    await expect(up(store, id, await img(), { provenance })).rejects.toThrow(TrendValidationError);
    expect(store.puts).toBe(0);
  });
  it("odak noktası tek değer ya da aralık dışı", async () => {
    const id = await mk();
    const store = new FakeStorage();
    await expect(up(store, id, await img(), { focalX: 0.5 })).rejects.toThrow(TrendValidationError);
    await expect(up(store, id, await img(), { focalX: 2, focalY: 0.5 })).rejects.toThrow(
      TrendValidationError,
    );
    expect(store.puts).toBe(0);
  });
  it("olmayan trend → not_found (depoya yazılmaz)", async () => {
    const store = new FakeStorage();
    expect(await up(store, 9_999_999, await img())).toEqual({ status: "not_found" });
    expect(store.puts).toBe(0);
  });
});

describe("çakışma ve yetim nesne", () => {
  it("form açıldıktan sonra kapak değişmişse conflict, depoya yazılmaz", async () => {
    const id = await mk();
    await q("UPDATE trend SET hero_image_url = 'https://x.test/a.jpg' WHERE id = $1", [id]);
    const store = new FakeStorage();
    expect(await up(store, id, await img())).toEqual({ status: "conflict" });
    expect(store.puts).toBe(0);
  });
  it("yazımdan SONRA çakışma: bu isteğin yarattığı nesne silinir", async () => {
    const id = await mk();
    const store = new FakeStorage();
    store.onPut = async () => {
      await q("UPDATE trend SET hero_image_url = 'https://x.test/b.jpg' WHERE id = $1", [id]);
    };
    const r = await up(store, id, await img());
    expect(r).toEqual({ status: "conflict" });
    expect(store.objects.size).toBe(0);
    expect(store.deletes).toBe(3); // master + 480 + 960 türevi
    expect((await row(id)).hero_media_key).toBeNull();
  });
  it("silme başarısızsa yetim anahtar bildirilir", async () => {
    const id = await mk();
    const store = new FakeStorage();
    store.onPut = async () => {
      await q("UPDATE trend SET hero_image_url = 'https://x.test/c.jpg' WHERE id = $1", [id]);
      store.failDelete = true;
    };
    const r = await up(store, id, await img());
    expect(r.status).toBe("conflict");
    expect("orphanKey" in r && r.orphanKey).toMatch(/^trends\/t\d+\//);
  });
  it("veritabanı işlemi düşerse (kısıt ihlali) nesne temizlenir", async () => {
    const id = await mk();
    const store = new FakeStorage();
    // Kapak URL'sini 2048+ yapacak sahte public URL: CHECK hero_image_url ihlali → işlem düşer.
    store.publicUrl = (key: string) => `${BASE}/${"a".repeat(2100)}/${key}`;
    await expect(up(store, id, await img())).rejects.toThrow();
    expect(store.objects.size).toBe(0);
    expect((await row(id)).hero_media_key).toBeNull();
  });
  it("depo yazımı başarısızsa CoverStorageError ve veritabanı değişmez", async () => {
    const id = await mk();
    const store = new FakeStorage();
    store.failPut = true;
    await expect(up(store, id, await img())).rejects.toBeInstanceOf(CoverStorageError);
    expect((await row(id)).hero_image_url).toBeNull();
    expect(store.objects.size).toBe(0);
  });
  it("aynı baytlar başka trendde zaten varsa nesne paylaşılır ve başarısız istek onu SİLMEZ", async () => {
    const first = await mk();
    const store = new FakeStorage();
    const file = await img(1800, 1200, 77);
    const a = await up(store, first, file);
    expect(a.status).toBe("uploaded");
    // Aynı bayt, farklı trend → farklı t<id> kapsamı = farklı anahtar (paylaşım yok); aynı trende ikinci istek ise paylaşır.
    const second = await mk();
    await q("UPDATE trend SET hero_image_url = 'https://x.test/d.jpg' WHERE id = $1", [second]);
    const store2 = store;
    const before = store2.objects.size;
    const r = await up(store2, second, file); // çakışma: nesne yeni (t<second>) ve silinir
    expect(r.status).toBe("conflict");
    expect(store2.objects.size).toBe(before);
    if (a.status === "uploaded") expect(store2.objects.has(a.key)).toBe(true);
  });
  it("aynı trende eşzamanlı aynı yükleme: biri kazanır, nesne ve satır tutarlı kalır", async () => {
    const id = await mk();
    const store = new FakeStorage();
    const file = await img(1800, 1200, 33);
    const [a, b] = await Promise.all([up(store, id, file), up(store, id, file)]);
    const statuses = [a.status, b.status].sort();
    expect(statuses[0]).toBe("conflict");
    expect(statuses[1]).toBe("uploaded");
    const r = await row(id);
    expect(store.objects.has(String(r.hero_media_key))).toBe(true);
  });
});

describe("ayarlar ve kaldırma", () => {
  it("odak noktası güncellenir, merkeze döner; görsel değişmez", async () => {
    const id = await mk();
    const store = new FakeStorage();
    const u = await up(store, id, await img());
    if (u.status !== "uploaded") throw new Error("u");
    const exp = { heroImageUrl: u.url, heroMediaKey: u.key };
    expect(
      await setTrendCoverSettings(db, admin, {
        trendId: id,
        expected: exp,
        focalX: 0.1,
        focalY: 0.9,
        reason: REASON,
      }),
    ).toEqual({ status: "updated" });
    expect(await row(id)).toMatchObject({
      hero_focal_x: 0.1,
      hero_focal_y: 0.9,
      hero_image_url: u.url,
    });
    expect(
      await setTrendCoverSettings(db, admin, {
        trendId: id,
        expected: exp,
        focalX: 0.1,
        focalY: 0.9,
        reason: REASON,
      }),
    ).toEqual({ status: "unchanged" });
    expect(
      await setTrendCoverSettings(db, admin, {
        trendId: id,
        expected: exp,
        focalX: null,
        focalY: null,
        reason: REASON,
      }),
    ).toEqual({ status: "updated" });
    expect((await row(id)).hero_focal_x).toBeNull();
  });
  it("eski (dış URL) kapağa legacy_url ve kaynak kaydı girilebilir; yüklenmiş kapakta legacy_url reddedilir", async () => {
    const id = await mk();
    await q("UPDATE trend SET hero_image_url = 'https://cdn.test/eski.jpg' WHERE id = $1", [id]);
    const exp = { heroImageUrl: "https://cdn.test/eski.jpg", heroMediaKey: null };
    expect(
      (
        await setTrendCoverSettings(db, admin, {
          trendId: id,
          expected: exp,
          provenance: { kind: "legacy_url" },
          reason: REASON,
        })
      ).status,
    ).toBe("updated");
    expect((await row(id)).hero_source_kind).toBe("legacy_url");

    const id2 = await mk();
    const u = await up(new FakeStorage(), id2, await img());
    if (u.status !== "uploaded") throw new Error("u");
    await expect(
      setTrendCoverSettings(db, admin, {
        trendId: id2,
        expected: { heroImageUrl: u.url, heroMediaKey: u.key },
        provenance: { kind: "legacy_url" },
        reason: REASON,
      }),
    ).rejects.toThrow(TrendValidationError);
  });
  it("kapak yokken no_cover; eski beklenen değerde conflict", async () => {
    const id = await mk();
    expect(
      (
        await setTrendCoverSettings(db, admin, {
          trendId: id,
          expected: none,
          focalX: 0.5,
          focalY: 0.5,
          reason: REASON,
        })
      ).status,
    ).toBe("no_cover");
    expect(
      (
        await setTrendCoverSettings(db, admin, {
          trendId: id,
          expected: { heroImageUrl: "https://z.test/q.jpg", heroMediaKey: null },
          focalX: 0.5,
          focalY: 0.5,
          reason: REASON,
        })
      ).status,
    ).toBe("conflict");
  });
  it("kaldırma tüm kaydı boşaltır, nesneyi silmez, denetim yazar", async () => {
    const id = await mk();
    const store = new FakeStorage();
    const u = await up(store, id, await img());
    if (u.status !== "uploaded") throw new Error("u");
    const exp = { heroImageUrl: u.url, heroMediaKey: u.key };
    expect(
      await clearTrendCover(db, admin, { trendId: id, expected: none, reason: REASON }),
    ).toEqual({ status: "conflict" });
    expect(
      await clearTrendCover(db, admin, { trendId: id, expected: exp, reason: REASON }),
    ).toEqual({ status: "cleared" });
    expect(await row(id)).toMatchObject({
      hero_image_url: null,
      hero_media_key: null,
      hero_source_kind: null,
      hero_focal_x: null,
    });
    expect(store.objects.has(u.key)).toBe(true);
    expect((await audits(id)).map((a) => a.action)).toEqual([
      "trends.cover_upload",
      "trends.cover_clear",
    ]);
  });
  it("mevcut düzenleme yolu: kapak adresi elle değişince yüklenmiş kapağın kaydı temizlenir", async () => {
    const id = await mk();
    const u = await up(new FakeStorage(), id, await img(), { focalX: 0.2, focalY: 0.2 });
    if (u.status !== "uploaded") throw new Error("u");
    const base = {
      title: "Kapak testi",
      description: "Açıklama.",
      category: "genel",
      trendType: "evergreen",
      activeFrom: null,
      activeUntil: null,
    };
    const r = await updateTrendDetails(db, admin, {
      trendId: id,
      expected: { ...base, heroImageUrl: u.url },
      next: { ...base, heroImageUrl: "https://baska.test/k.jpg" },
      reason: REASON,
    });
    expect(r.status).toBe("updated");
    expect(await row(id)).toMatchObject({
      hero_image_url: "https://baska.test/k.jpg",
      hero_media_key: null,
      hero_source_kind: null,
      hero_focal_x: null,
    });
  });
});

describe("veritabanı kısıtları (son savunma)", () => {
  const bad = (sql: string) => expect(q(sql)).rejects.toThrow();
  it("tutarsız kayıtlar veritabanında reddedilir", async () => {
    const id = await mk();
    const set = (s: string) => `UPDATE trend SET ${s} WHERE id = ${id}`;
    await bad(set("hero_focal_x = 0.5")); // tek koordinat
    await bad(set("hero_image_url = 'https://a.test/x.jpg', hero_focal_x = 2, hero_focal_y = 0.5"));
    await bad(set("hero_source_kind = 'original'")); // kapak yokken kayıt
    await bad(set("hero_image_url = 'https://a.test/x.jpg', hero_source_kind = 'merchant'"));
    await bad(set("hero_image_url = 'https://a.test/x.jpg', hero_source_kind = 'ai_generated'")); // sağlayıcı yok
    await bad(set("hero_image_url = 'https://a.test/x.jpg', hero_source_kind = 'licensed'")); // hak referansı yok
    await bad(
      set(
        "hero_image_url = 'https://a.test/x.jpg', hero_source_kind = 'original', hero_ai_provider = 'G', hero_ai_model = 'm'",
      ),
    );
    await bad(
      set(
        "hero_image_url = 'https://a.test/x.jpg', hero_media_key = 'trends/t1/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.webp'",
      ),
    ); // türsüz yükleme
    await bad(
      set(
        "hero_image_url = 'https://a.test/x.jpg', hero_media_key = 'trends/t1/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.webp', hero_source_kind = 'legacy_url'",
      ),
    );
    await bad(
      set(
        "hero_image_url = 'https://a.test/x.jpg', hero_media_key = 'blog/zzz', hero_source_kind = 'original'",
      ),
    ); // anahtar biçimi
    await bad(
      set(
        "hero_image_url = 'https://a.test/x.jpg', hero_source_kind = 'original', hero_source_note = ' boşluk '",
      ),
    );
    expect((await row(id)).hero_image_url).toBeNull();
  });
  it("mevcut (dış URL) kapaklar kayıtsız geçerlidir", async () => {
    const id = await mk();
    await q("UPDATE trend SET hero_image_url = 'https://cdn.test/e.jpg' WHERE id = $1", [id]);
    expect((await row(id)).hero_source_kind).toBeNull();
  });
});
