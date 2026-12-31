/**
 * Ürün sayfasının gerçek çizimi (karar 0366): tek/çok mağaza, stok dışı, misafir/girişli,
 * yenileme ve yeniden giriş. Gerçek yerel Postgres; yalnız `next/*` taklit edilir.
 */
import { createAlert, generateRawToken, hashToken, saveItem } from "@arilla/core";
import { createDatabase, getDatabase } from "@arilla/db";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ token: undefined as string | undefined }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "session" && state.token ? { name, value: state.token } : undefined,
    set: () => {},
    delete: () => {},
  }),
  headers: async () => new Headers({ "user-agent": "vitest" }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
  permanentRedirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
  notFound: () => {
    throw new Error("notFound");
  },
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => "/urun/x",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/cache", () => ({
  revalidatePath: () => {},
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

function assertLocal(name: string): string {
  const url = process.env[name];
  if (!url) throw new Error(`${name} tanımlı değil`);
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(new URL(url).hostname)) {
    throw new Error(`${name} yerel değil; bu test yalnızca yerel veritabanında çalışır.`);
  }
  return url;
}

type OwnerClient = ReturnType<typeof createDatabase>["$client"];
let ownerPool: OwnerClient | undefined;
async function owner<T>(fn: (client: OwnerClient) => Promise<T>): Promise<T> {
  ownerPool ??= createDatabase(assertLocal("DATABASE_URL_OWNER")).$client;
  return fn(ownerPool);
}

const suffix = `pdp-${Date.now().toString(36)}`;
const merchants: number[] = [];
const products: number[] = [];
const slugs: Record<string, { id: number; slug: string }> = {};
let userId = 0;

async function addProduct(
  key: string,
  offers: { price: number; inStock: boolean }[],
): Promise<void> {
  await owner(async (client) => {
    const slug = `${key}-${suffix}`;
    const row = await client.query(
      `INSERT INTO product (slug, title, min_price, offer_count) VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [slug, `Sayfa ${key}`, offers[0]?.price, offers.length],
    );
    const id = Number(row.rows[0].id);
    products.push(id);
    slugs[key] = { id, slug };
    for (const [index, offer] of offers.entries()) {
      await client.query(
        `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price,
                            in_stock, is_active)
         VALUES ($1, $2, $3, 'https://example.test/x', $4, $5, $6, TRUE)`,
        [merchants[index], id, `${slug}-${index}`, `Sayfa ${key}`, offer.price, offer.inStock],
      );
    }
  });
}

async function login(): Promise<string> {
  const token = generateRawToken();
  await owner((client) =>
    client.query(
      "INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')",
      [userId, hashToken(token)],
    ),
  );
  return token;
}

async function render(key: string, query: Record<string, string> = {}): Promise<Document> {
  const { default: Page } = await import("./page.tsx");
  const html = renderToStaticMarkup(
    (await Page({
      params: Promise.resolve({ slug: slugs[key]?.slug ?? "" }),
      searchParams: Promise.resolve(query),
    })) as ReactElement,
  );
  // @ts-expect-error jsdom tip bildirimi depoda yok; yalnız HTML okumak için kullanılır.
  const { JSDOM } = await import("jsdom");
  return new JSDOM(html).window.document;
}

const buttons = (doc: Document) => [...doc.querySelectorAll("button")].map((b) => b.textContent);
const BAR = 'section[aria-label="Fiyat ve mağaza"]';
/** Sayfa içi mağaza çıkışları; mobil sabit çubuk (karar 0372) ayrıca sınanır. */
const exits = (doc: Document) =>
  [...doc.querySelectorAll('a[href^="/git/"]')]
    .filter((a) => !a.closest(BAR))
    .map((a) => a.textContent);

beforeAll(async () => {
  vi.stubEnv("PRODUCT_ACCESS", "open");
  assertLocal("DATABASE_URL");
  await owner(async (client) => {
    for (const label of ["Alfa", "Beta"]) {
      const row = await client.query(
        `INSERT INTO merchant (slug, name, domain, source_type)
         VALUES ($1, $2, $3, 'xml_feed') RETURNING id`,
        [`${label}-${suffix}`.toLowerCase(), label, `${label}-${suffix}.example.test`],
      );
      merchants.push(Number(row.rows[0].id));
    }
    const user = await client.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
      `${suffix}@example.test`,
    ]);
    userId = Number(user.rows[0].id);
  });
  await addProduct("single", [{ price: 10_000, inStock: true }]);
  await addProduct("multi", [
    { price: 10_000, inStock: false },
    { price: 12_000, inStock: true },
  ]);
  await addProduct("soldout", [
    { price: 10_000, inStock: false },
    { price: 12_000, inStock: false },
  ]);
  await addProduct("nooffer", []);
  await addProduct("confirm", [{ price: 10_000, inStock: true }]);
  // Daha pahalı bir benzer: "daha uygun" bölümü bu yüzden hiç çizilmemeli.
  await addProduct("pricier", [{ price: 90_000, inStock: true }]);
  await owner((client) =>
    client.query(
      "INSERT INTO similarity_edge (product_a, product_b, kind, score) VALUES ($1, $2, 'visual', 0.9)",
      [slugs.single?.id, slugs.pricier?.id],
    ),
  );
});

afterAll(async () => {
  await owner(async (client) => {
    await client.query("DELETE FROM similarity_edge WHERE product_a = ANY($1)", [products]);
    for (const table of ["saved_item", "alert", "product_view", "session", "user_activity_event"]) {
      await client.query(`DELETE FROM ${table} WHERE user_id = $1`, [userId]);
    }
    await client.query("DELETE FROM user_activity_summary WHERE user_id = $1", [userId]);
    await client.query("DELETE FROM app_user WHERE id = $1", [userId]);
    // Fiyat gözlemi olan teklif silinemez (kural 4: price_point değişmez); o kayıtlar kalır.
    await client.query(
      `DELETE FROM offer o WHERE o.merchant_id = ANY($1)
          AND NOT EXISTS (SELECT 1 FROM price_point p WHERE p.offer_id = o.id)`,
      [merchants],
    );
    await client.query(
      "DELETE FROM product p WHERE p.id = ANY($1) AND NOT EXISTS (SELECT 1 FROM offer o WHERE o.product_id = p.id)",
      [products],
    );
    await client.query(
      "DELETE FROM merchant m WHERE m.id = ANY($1) AND NOT EXISTS (SELECT 1 FROM offer o WHERE o.merchant_id = m.id)",
      [merchants],
    );
    await client.end();
  });
  await getDatabase().$client.end();
});

describe("ürün sayfası (karar 0366)", () => {
  it("single store: one primary exit and no 'cheaper' section for a pricier neighbour", async () => {
    state.token = undefined;
    const doc = await render("single");
    expect(exits(doc)).toEqual(["Alfa'da aç"]);
    expect(doc.body.textContent).not.toContain("Daha uygun fiyatlı alternatifler");
    expect(doc.body.textContent).not.toContain("Şu an stokta yok");
  });

  it("multiple stores: the sold-out row says 'check', the in-stock one is primary", async () => {
    const doc = await render("multi");
    expect(exits(doc)).toEqual(["Beta'da aç", "Alfa'da kontrol et", "Beta'da aç"]);
    expect(doc.body.textContent).toContain("En uygun fiyat");
  });

  // Karar 0395
  it("comparison table only with two or more listings; difference is against the marked offer", async () => {
    state.token = undefined;
    const single = await render("single");
    expect(single.querySelector("#magazalar")).toBeNull();

    const multi = await render("multi");
    const rows = [...multi.querySelectorAll("#magazalar li")].map((li) => li.textContent ?? "");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain("Fark: −20 TL");
    expect(rows[1]).toContain("En uygun fiyat");
    expect(rows[1]).not.toContain("Fark:");
    expect(multi.querySelector("#magazalar")?.textContent).toContain("2 mağaza ilanı");
    expect(multi.querySelector("#birincil-cikis")?.textContent).toBe("Beta'da aç");
    // Sunucu çizimi ve betiksiz durum: çubuk görünür; gizleme yalnız istemcide.
    expect(multi.querySelector(BAR)?.getAttribute("data-visible")).toBe("true");
  });

  it("sold out: status is prominent, no 'best price' and the alert is a restock alert", async () => {
    const doc = await render("soldout");
    expect(exits(doc)).toEqual(["Alfa'da kontrol et", "Alfa'da kontrol et", "Beta'da kontrol et"]);
    expect(doc.body.textContent).toContain("mağazada durum değişmiş olabilir");
    expect(doc.body.textContent).not.toContain("En uygun fiyat");
    expect(buttons(doc)).toContain("Stoğa gelince haber ver");
  });

  it("guest sees no saved state; the user keeps it across reload and re-login", async () => {
    const db = getDatabase();
    const productId = slugs.single?.id as number;
    await saveItem(db, { userId, productId });
    await createAlert(db, { userId, productId, kind: "price_drop", targetPrice: 9_000 });

    state.token = undefined;
    expect(buttons(await render("single"))).toContain("Kaydet");

    for (const token of [await login(), await login()]) {
      state.token = token;
      for (let reload = 0; reload < 2; reload += 1) {
        const doc = await render("single");
        expect(buttons(doc)).toEqual(expect.arrayContaining(["Kaydedildi", "Alarm kuruldu"]));
        expect(doc.body.textContent).toContain("Fiyat 90 TL ya da altına düşünce haber vereceğiz.");
      }
    }
  });

  // Karar 0369
  it("a target carried through sign-in is only prefilled for confirmation", async () => {
    const productId = slugs.confirm?.id as number;
    const alarms = () =>
      owner(async (client) => {
        const res = await client.query("SELECT 1 FROM alert WHERE product_id = $1", [productId]);
        return res.rowCount;
      });
    const input = (doc: Document) => doc.querySelector<HTMLInputElement>('input[type="text"]');

    state.token = undefined;
    expect(input(await render("confirm", { alarm: "8990" }))).toBeNull();

    state.token = await login();
    const doc = await render("confirm", { alarm: "8990" });
    expect(input(doc)?.value).toBe("89,90");
    expect(buttons(doc)).toContain("Alarmı kur");
    expect(await alarms()).toBe(0);

    for (const bad of ["-5", "1.5", "abc", "0"]) {
      expect(input(await render("confirm", { alarm: bad }))).toBeNull();
    }
  });

  it("a product without any price offers no restock alarm in disguise", async () => {
    state.token = undefined;
    const doc = await render("nooffer");
    expect(buttons(doc)).toContain("Fiyat alarmı kur");
    expect(buttons(doc)).not.toContain("Stoğa gelince haber ver");
    expect(doc.querySelector("#fiyat-gecmisi svg")).toBeNull();
    expect(doc.body.textContent).toContain("Bu ürün için henüz fiyat gözlemi yok.");
  });
});

describe("ürün sayfası: fiyat, mobil çubuk, renk ve kategori (karar 0372)", () => {
  const observe = (key: string, price: number, daysAgo: number) =>
    owner((client) =>
      client.query(
        `INSERT INTO price_point (offer_id, price, in_stock, observed_at)
         SELECT id, $2, TRUE, now() - make_interval(days => $3) FROM offer WHERE product_id = $1`,
        [slugs[key]?.id, price, daysAgo],
      ),
    );

  it("calls an old observation 'last seen' everywhere and dates it", async () => {
    state.token = undefined;
    await addProduct("stale", [{ price: 10_000, inStock: true }]);
    await observe("stale", 10_000, 10);
    const doc = await render("stale");
    const text = doc.body.textContent ?? "";
    expect(text).toContain("Son görülen fiyat");
    expect(text).toContain("tarihinde gözlendi");
    expect(text).not.toContain("önce güncellendi");
    expect(text).not.toContain("En uygun teklif");
    expect(text).not.toContain("En uygun fiyat");
    expect(text).not.toContain("Son 90 günün en düşük fiyatı");
    expect(doc.querySelector(BAR)?.textContent).toContain("Son görülen fiyat");
  });

  it("labels the cheapest stale row as last seen and claims 90 days only with coverage", async () => {
    await addProduct("stalemulti", [
      { price: 10_000, inStock: true },
      { price: 12_000, inStock: true },
    ]);
    await observe("stalemulti", 10_000, 10);
    const stale = (await render("stalemulti")).body.textContent ?? "";
    expect(stale).toContain("Son görülen en düşük fiyat");
    expect(stale).not.toContain("En uygun fiyat");

    await addProduct("covered", [{ price: 10_000, inStock: true }]);
    await observe("covered", 10_000, 0);
    expect((await render("covered")).body.textContent).not.toContain("Son 90 günün");
    await observe("covered", 11_000, 89);
    expect((await render("covered")).body.textContent).toContain("Son 90 günün en düşük fiyatı");
  });

  it("keeps a fresh price as is", async () => {
    await addProduct("fresh", [{ price: 10_000, inStock: true }]);
    await observe("fresh", 10_000, 0);
    const doc = await render("fresh");
    expect(doc.body.textContent).not.toContain("Son görülen fiyat");
    expect(doc.querySelector(BAR)?.textContent).toContain("En uygun teklif");
  });

  it("the mobile bar uses the same attributed exit; sold out stays secondary", async () => {
    const single = await render("single");
    const hrefs = [...single.querySelectorAll('a[href*="surface=product_primary"]')].map((a) =>
      a.getAttribute("href"),
    );
    expect(hrefs).toHaveLength(2);
    expect(new Set(hrefs).size).toBe(1);

    const soldOut = (await render("soldout")).querySelector(BAR);
    expect(soldOut?.textContent).toContain("Şu an stokta yok");
    expect(soldOut?.querySelector("a")?.textContent).toBe("Alfa'da kontrol et");
    expect(soldOut?.querySelector("a")?.className).toContain("checkCta");

    expect((await render("nooffer")).querySelector(BAR)).toBeNull();
  });

  it("shows the category trail as text and marks the selected colour", async () => {
    await addProduct("black", [{ price: 10_000, inStock: true }]);
    await addProduct("grey", [{ price: 10_000, inStock: true }]);
    const ids = await owner(async (client) => {
      const insert = (slug: string, name: string, parent: number | null) =>
        client.query(
          "INSERT INTO category (slug, name, parent_id, path) VALUES ($1, $2, $3, $1) RETURNING id",
          [`${slug}-${suffix}`, name, parent],
        );
      const root = Number((await insert("kok", "Kök", null)).rows[0].id);
      const leaf = Number((await insert("yaprak", "Yaprak", root)).rows[0].id);
      for (const [key, color] of [
        ["black", "Siyah"],
        ["grey", "Gri"],
      ] as const) {
        await client.query(
          "UPDATE product SET category_id = $2, model_key = $3, color = $4 WHERE id = $1",
          [slugs[key]?.id, leaf, suffix, color],
        );
      }
      return [leaf, root];
    });
    try {
      const doc = await render("black");
      const trail = doc.querySelector('nav[aria-label="Kategori izi"]');
      expect([...(trail?.querySelectorAll("li") ?? [])].map((li) => li.textContent)).toEqual([
        "Ana sayfa",
        "Kök",
        "Yaprak",
      ]);
      expect([...(trail?.querySelectorAll("a") ?? [])].map((a) => a.getAttribute("href"))).toEqual([
        "/",
      ]);
      expect(doc.querySelector('[aria-current="true"]')?.textContent).toContain("Siyah");
      expect(doc.querySelector(`a[href="/urun/${slugs.grey?.slug}"]`)?.textContent).toContain(
        "Gri",
      );
    } finally {
      await owner(async (client) => {
        await client.query("UPDATE product SET category_id = NULL WHERE category_id = ANY($1)", [
          ids,
        ]);
        for (const id of ids) await client.query("DELETE FROM category WHERE id = $1", [id]);
      });
    }
  });
});
