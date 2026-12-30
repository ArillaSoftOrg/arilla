/**
 * Tematik vitrinler (karar 0359) — gerçek başsız Chrome (CDP), çalışan bir `next dev/start`'a.
 * Sunucu ve test AYNI izole yerel veritabanını ve SESSION_SECRET'i kullanır; sunucuda
 * `TRENDS_TERM_READ=on`.
 *
 *   E2E_BASE_URL=http://127.0.0.1:3412 [E2E_SHOT_DIR=/yol] [E2E_IMAGE_URLS=a,b,c] \
 *   pnpm --filter @arilla/web test:e2e trend-showcase-ui
 *
 * Kapsam: yönetim ekranından oluşturma, başlık/açıklama, koleksiyon bağlama/çıkarma, iki düzeyde
 * sıralama, tarih, yayınlama/yayından kaldırma, sınır, arşiv, önizleme; kamu sayfasında 0/1/2/3/4
 * kart, 390 ve 1440 px, açık ve koyu tema, yatay taşma ve tek kartın satırı doldurması.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generateRawToken, hashToken } from "@arilla/core";
import { rejectAll, serializeConsent } from "@arilla/core/cookie-consent";
import { createDatabase } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Browser, type CdpPage, findChrome } from "./cdp.ts";

function requireLocal(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} tanımlı değil`);
  const host = new URL(value).hostname;
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
    throw new Error(`${name} yerel değil (${host}); E2E yalnızca yerelde çalışır.`);
  }
  return value;
}

const BASE = requireLocal("E2E_BASE_URL").replace(/\/+$/, "");
const CHROME = findChrome();
const SHOTS = process.env.E2E_SHOT_DIR;
const IMAGES = (process.env.E2E_IMAGE_URLS ?? "https://img.example.test/kapak.webp").split(",");
const TAG = `vt${Date.now().toString(36)}`;
const REASON = "e2e vitrin testi";
const TITLES = [
  "Kampüste ilk hafta",
  "Yurt odası düzeni",
  "Ev ofis başlangıcı",
  "Hafta sonu kaçamağı",
  "Sofrayı tamamla",
];

const owner = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await owner.query(text, params)).rows as T[];

let browser: Browser;
let page: CdpPage;
let pub: CdpPage;
let adminId = 0;
let published: number[] = [];
let vitrine = 0;
const trends: number[] = [];

async function until(p: CdpPage, expression: string, ms = 30_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await p.evaluate<boolean>(`Boolean(${expression})`)) return;
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`zaman aşımı: ${expression.slice(0, 160)}`);
}
async function shot(p: CdpPage, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await p.screenshot(true), "base64"));
}
const ready = (p: CdpPage) =>
  until(
    p,
    `(() => { const el = document.querySelector("dialog button"); return el && Object.keys(el).some((k) => k.startsWith("__reactProps")); })()`,
  );
async function open(path: string) {
  await page.goto(`${BASE}${path}`);
  await ready(page);
}
/** Düğmeye bas (`index`: aynı adlı tetikleyicilerden hangisi), formu doldur, gerekçe yaz, gönder. */
async function dialog(
  trigger: string,
  submit: string,
  fields: Record<string, string> = {},
  index = 0,
) {
  await page.evaluate(`(() => {
    const b = [...document.querySelectorAll("button")].filter((x) => x.textContent.trim() === ${JSON.stringify(trigger)} && !x.closest("dialog"))[${index}];
    if (!b || b.disabled) throw new Error("düğme yok: ${trigger}"); b.click(); })()`);
  await until(page, "document.querySelector('dialog[open]')");
  for (const [name, value] of Object.entries({ ...fields, reason: REASON })) {
    await page.evaluate(`(() => {
      const el = document.querySelector('dialog[open] [name="${name}"]');
      if (!el) throw new Error("alan yok: ${name}");
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
        : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
    })()`);
  }
  await until(
    page,
    `[...document.querySelectorAll("dialog[open] button[type=submit]")].some((b) => !b.disabled)`,
  );
  await page.evaluate(`(() => {
    const b = document.querySelector("dialog[open] button[type=submit]");
    if (b.textContent.trim() !== ${JSON.stringify(submit)}) throw new Error("beklenmeyen düğme: " + b.textContent);
    b.click(); })()`);
  await until(page, `!document.querySelector("dialog[open]")`);
}

interface PublicSection {
  id: string;
  title: string;
  description: string | null;
  count: number;
  hrefs: string[];
}
async function sections(): Promise<PublicSection[]> {
  await pub.goto(`${BASE}/trendler`);
  // Akışla gelen içerik önce gizli durur: görünür olana kadar beklenir (ölçümler sıfır okumasın).
  await until(pub, "document.querySelector('#trend-all')?.getBoundingClientRect().width > 0");
  return pub.evaluate<
    PublicSection[]
  >(`[...document.querySelectorAll('section[id^="trend-tema-"]')].map((s) => ({
    id: s.id.replace("trend-tema-", ""),
    title: s.querySelector("h2").textContent,
    description: s.querySelector("h2 + p")?.textContent ?? null,
    count: Number(s.dataset.count),
    hrefs: [...s.querySelectorAll("h3 a")].map((a) => a.getAttribute("href").split("/").pop()),
  }))`);
}
/** 390 px: kart sayısına göre satır düzeni ve korunan sayfa kenar boşluğu. */
async function expectPhoneLayout() {
  const layouts = await pub.evaluate<{ count: number; rows: number[][]; inset: number[] }[]>(
    `[...document.querySelectorAll('section[id^="trend-tema-${TAG}"]')].map((s) => {
      const rects = [...s.querySelectorAll("article")].map((a) => a.getBoundingClientRect());
      const tops = [...new Set(rects.map((r) => Math.round(r.top)))];
      const box = s.getBoundingClientRect();
      return {
        count: rects.length,
        rows: tops.map((top) => rects.filter((r) => Math.round(r.top) === top).map((r) => Math.round(r.width))),
        inset: [Math.round(box.left), Math.round(document.documentElement.clientWidth - box.right)],
      };
    })`,
  );
  for (const { count, rows, inset } of layouts) {
    expect(inset).toEqual([16, 16]);
    expect(rows.map((r) => r.length)).toEqual(
      { 1: [1], 2: [2], 3: [1, 2], 4: [2, 2] }[count as 1 | 2 | 3 | 4],
    );
    if (count === 2) expect(rows[0]?.[0]).toBe(rows[0]?.[1]);
    if (count === 4) {
      // Asimetrik: ilk satır geniş + dar, ikinci satır dar + geniş.
      const [first, second] = rows as [number[], number[]];
      expect(first[0] as number).toBeGreaterThan((first[1] as number) * 1.3);
      expect(second[1] as number).toBeGreaterThan((second[0] as number) * 1.3);
    }
  }
}
const mine = async () => (await sections()).filter((s) => s.id.startsWith(TAG));
const slugOf = (i: number) => `${TAG}-${i}`;

beforeAll(async () => {
  if (!CHROME) return;
  const user = await q<{ id: string }>(
    "INSERT INTO app_user (email, role) VALUES ($1, 'admin') RETURNING id",
    [`${TAG}@test.local`],
  );
  adminId = Number(user[0]?.id);
  const token = generateRawToken();
  await q(
    "INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '4 hours')",
    [adminId, hashToken(token)],
  );
  const brand = await q<{ id: string }>(
    "INSERT INTO brand (slug, name, name_norm) VALUES ($1, $1, $1) RETURNING id",
    [`${TAG}-marka`],
  );
  const products: number[] = [];
  for (let i = 0; i < 6; i += 1) {
    const row = await q<{ id: string }>(
      `INSERT INTO product (slug, title, brand_id, primary_image_url, min_price, in_stock_count, offer_count)
       VALUES ($1, $1, $2, $3, 10000, 1, 1) RETURNING id`,
      [`${TAG}-u${i}`, brand[0]?.id, IMAGES[i % IMAGES.length]],
    );
    products.push(Number(row[0]?.id));
  }
  for (const [i, title] of TITLES.entries()) {
    const row = await q<{ id: string }>(
      `INSERT INTO trend (slug, title, description, category, status, featured, sort_order, hero_image_url)
       VALUES ($1, $2, 'Günlük hayata eşlik eden, birlikte düşünülmüş parçalardan bir seçki.',
               'genel', 'published', $3, $4, $5) RETURNING id`,
      [slugOf(i), title, i === 4, i, IMAGES[i % IMAGES.length]],
    );
    trends.push(Number(row[0]?.id));
    for (const [order, productId] of products.entries()) {
      await q("INSERT INTO trend_product (trend_id, product_id, sort_order) VALUES ($1, $2, $3)", [
        row[0]?.id,
        productId,
        order,
      ]);
    }
  }
  // Diğer testlerden kalan yayındaki vitrinler sınırı doldurmasın; sonda geri açılır.
  published = (
    await q<{ id: string }>(
      "UPDATE trend_term SET showcase_published = FALSE WHERE showcase_published RETURNING id",
    )
  ).map((r) => Number(r.id));
  await q("UPDATE trend_showcase_setting SET max_visible = 3");
  browser = await Browser.launch(CHROME);
  const consent = encodeURIComponent(serializeConsent(rejectAll()));
  page = await browser.newPage();
  await page.setCookie(BASE, "session", token);
  await page.setCookie(BASE, "cookie_consent", consent);
  await page.setViewport({ width: 1280, height: 900 });
  pub = await browser.newPage();
  await pub.setViewport({ width: 1440, height: 900 });
}, 120_000);

afterAll(async () => {
  await browser?.close();
  if (CHROME) {
    await owner.query("DELETE FROM trend WHERE slug LIKE $1", [`${TAG}-%`]);
    await owner.query(
      "UPDATE trend_term SET showcase_published = FALSE, is_visible = FALSE WHERE slug LIKE $1",
      [`${TAG}-%`],
    );
    await owner.query(
      "UPDATE trend_term SET showcase_published = TRUE WHERE id = ANY($1::bigint[])",
      [published],
    );
    await owner.query("UPDATE trend_showcase_setting SET max_visible = 3");
  }
  await owner.end();
});

describe.skipIf(!CHROME)("tematik vitrinler (gerçek tarayıcı)", () => {
  it("oluşturma: yeni vitrin taslaktır ve sayfada bölüm açmaz", async () => {
    await open("/yonetim/trendler/vitrinler");
    await dialog("Yeni vitrin", "Oluştur", {
      label: "Yeni ev kuranlara",
      slug: `${TAG}-ev`,
      description: "İlk evin temel parçaları.",
    });
    const row = await q<{ id: string; showcase_published: boolean }>(
      "SELECT id, showcase_published FROM trend_term WHERE slug = $1",
      [`${TAG}-ev`],
    );
    expect(row[0]?.showcase_published).toBe(false);
    vitrine = Number(row[0]?.id);
    expect(await mine()).toEqual([]);
  }, 120_000);

  it("koleksiyon bağlama, önizleme, yayınlama: tek kartlı vitrin satırı doldurur", async () => {
    await open(`/yonetim/trendler/vitrinler/${vitrine}`);
    await dialog("Koleksiyon ekle", "Ekle", { trendId: String(trends[0]) });
    await until(
      page,
      `document.querySelector('[aria-labelledby=onizleme] section[data-count="1"]')`,
    );
    expect(await mine()).toEqual([]); // taslak
    expect(await pub.evaluate<string>("document.body.textContent")).not.toContain(
      "Yeni ev kuranlara",
    );
    await dialog("Yayınla", "Yayınla");
    await until(page, "document.body.innerText.includes('Yayından kaldır')");
    await shot(page, "yonetim-vitrin-ayrinti");
    expect(await mine()).toEqual([
      {
        id: `${TAG}-ev`,
        title: "Yeni ev kuranlara",
        description: "İlk evin temel parçaları.",
        count: 1,
        hrefs: [slugOf(0)],
      },
    ]);
    const gap = await pub.evaluate<number>(`(() => {
      const s = document.querySelector('#trend-tema-${TAG}-ev');
      return s.getBoundingClientRect().right - s.querySelector("article").getBoundingClientRect().right;
    })()`);
    expect(Math.abs(gap)).toBeLessThan(48);
    const width = await pub.evaluate<number>(
      `document.querySelector('#trend-tema-${TAG}-ev article').getBoundingClientRect().width`,
    );
    expect(width).toBeGreaterThan(800); // 1440 px: kart satırın çoğunu kaplar, sola sıkışmaz
  }, 120_000);

  it("sıralama, başlık ve açıklama sayfaya yansır", async () => {
    await open(`/yonetim/trendler/vitrinler/${vitrine}`);
    await dialog("Koleksiyon ekle", "Ekle", { trendId: String(trends[1]) });
    await until(
      page,
      `document.querySelector('[aria-labelledby=onizleme] section[data-count="2"]')`,
    );
    expect((await mine())[0]?.hrefs).toEqual([slugOf(0), slugOf(1)]);
    await open(`/yonetim/trendler/vitrinler/${vitrine}`);
    await dialog("Aşağı", "Taşı"); // ilk satırın "Aşağı"sı
    expect((await mine())[0]?.hrefs).toEqual([slugOf(1), slugOf(0)]);
    await open(`/yonetim/trendler/vitrinler/${vitrine}`);
    await dialog("Başlığı düzenle", "Kaydet", { label: "Yeni eve hazırlık" });
    await dialog("Açıklamayı düzenle", "Kaydet", { description: "Taşınırken işe yarayanlar." });
    expect((await mine())[0]).toMatchObject({
      title: "Yeni eve hazırlık",
      description: "Taşınırken işe yarayanlar.",
    });
  }, 120_000);

  it("tarih: gelecekteki ya da biten vitrin gizlenir, tarihsiz geri gelir", async () => {
    await open(`/yonetim/trendler/vitrinler/${vitrine}`);
    await dialog("Tarihleri düzenle", "Kaydet", { firstDay: "2031-01-01", lastDay: "2031-02-01" });
    await until(page, "document.body.innerText.includes('Zamanlanmış')");
    expect(await mine()).toEqual([]);
    await open(`/yonetim/trendler/vitrinler/${vitrine}`);
    await dialog("Tarihleri düzenle", "Kaydet", { firstDay: "2020-01-01", lastDay: "2020-02-01" });
    await until(page, "document.body.innerText.includes('Süresi doldu')");
    expect(await mine()).toEqual([]);
    await open(`/yonetim/trendler/vitrinler/${vitrine}`);
    await dialog("Tarihleri düzenle", "Kaydet", { firstDay: "", lastDay: "" });
    expect(await mine()).toHaveLength(1);
  }, 120_000);

  it("çoklu üyelik, 2/3/4 kart, vitrin sırası ve sınır; iki genişlik ve iki tema", async () => {
    // Kalan vitrinler hızlı kurulum için doğrudan yazılır (yazma yolu yukarıda ekrandan sınandı).
    const make = async (key: string, label: string, sort: number, members: number[]) => {
      const row = await q<{ id: string }>(
        `INSERT INTO trend_term (kind, slug, label, sort_order, showcase_published)
         VALUES ('theme', $1, $2, $3, TRUE) RETURNING id`,
        [`${TAG}-${key}`, label, sort],
      );
      for (const i of members) {
        await q(
          "INSERT INTO trend_term_link (trend_id, term_id, kind, role) VALUES ($1, $2, 'theme', 'member')",
          [trends[i], row[0]?.id],
        );
      }
    };
    await make("uc", "Hediye rehberi", 9001, [0, 2, 3]);
    await make("dort", "Seyahat hazırlığı", 9002, [0, 1, 2, 3]);
    await make("tek", "İş hayatına özel", 9003, [2]);
    let shown = await mine();
    expect(shown.map((s) => s.count)).toHaveLength(3); // sınır 3
    for (const scheme of ["light", "dark"] as const) {
      for (const width of [390, 1440]) {
        await pub.setColorScheme(scheme);
        await pub.setViewport({ width, height: 900 });
        await sections();
        await pub.evaluate(`(async () => {
          for (const i of document.querySelectorAll('section[id^="trend-tema-"] img')) {
            i.loading = "eager";
            await Promise.race([i.decode().catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
          }
        })()`);
        expect(
          await pub.evaluate<number>(
            "document.documentElement.scrollWidth - document.documentElement.clientWidth",
          ),
        ).toBeLessThanOrEqual(0);
        if (width === 390) await expectPhoneLayout();
        await shot(pub, `vitrin-${width}-${scheme}`);
      }
    }
    await pub.setViewport({ width: 1440, height: 900 });
    await open("/yonetim/trendler/vitrinler");
    await dialog("Sınırı değiştir", "Kaydet", { limit: "4" });
    shown = await mine();
    expect(shown).toHaveLength(4);
    expect(shown.map((s) => s.count).sort()).toEqual([1, 2, 3, 4]);
    await shot(pub, "vitrin-1440-sinir-4");
    await pub.setViewport({ width: 390, height: 900 });
    await sections();
    await shot(pub, "vitrin-390-sinir-4");
    await pub.setViewport({ width: 1440, height: 900 });
    // vitrin sırası: listedeki son satırı bir yukarı al
    const before = shown.map((s) => s.id);
    await open("/yonetim/trendler/vitrinler");
    const lastRow = await page.evaluate<number>(
      `[...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Yukarı" && !b.closest("dialog")).length - 1`,
    );
    await dialog("Yukarı", "Taşı", {}, lastRow);
    const order = await q<{ slug: string }>(
      "SELECT slug FROM trend_term WHERE kind = 'theme' ORDER BY sort_order, id",
    );
    expect((await mine()).map((s) => s.id)).toEqual(
      order.map((r) => r.slug).filter((slug) => before.includes(slug)),
    );
    await shot(page, "yonetim-vitrin-liste");
  }, 180_000);

  it("önizleme canlıyla aynı sıra, metin ve tipografiyi kullanır; gösterilmeyenin nedeni yazar", async () => {
    await pub.setViewport({ width: 1440, height: 900 });
    await page.setViewport({ width: 1440, height: 900 });
    await q(
      "INSERT INTO trend_term_link (trend_id, term_id, kind, role) VALUES ($1, $2, 'theme', 'member')",
      [trends[4], vitrine],
    );
    await q("UPDATE trend SET status = 'draft' WHERE id = $1", [trends[4]]);
    const cards = (root: string) => `(() => {
      const font = (el) => { const c = getComputedStyle(el); return [c.fontFamily, c.fontSize, c.fontWeight, c.fontStyle].join("|"); };
      const s = document.querySelector('${root}');
      return {
        heading: font(s.querySelector("h2")),
        cards: [...s.querySelectorAll("article")].map((a) => ({
          text: a.textContent,
          title: font(a.querySelector("h3")),
          body: font(a.querySelector("h3 ~ p:last-of-type")),
        })),
      };
    })()`;
    await sections();
    const live = await pub.evaluate<unknown>(cards(`#trend-tema-${TAG}-ev`));
    await open(`/yonetim/trendler/vitrinler/${vitrine}`);
    await until(
      page,
      "document.querySelector('[aria-labelledby=onizleme] article')?.getBoundingClientRect().width > 0",
    );
    expect(
      await page.evaluate<unknown>(cards(`[aria-labelledby=onizleme] #trend-tema-${TAG}-ev`)),
    ).toEqual(live);
    const text = await page.evaluate<string>("document.body.innerText");
    expect(text).toContain("Kartı gösterilir");
    expect(text).toContain("Gösterilmez: koleksiyon yayında değil");
    await q("UPDATE trend SET status = 'published' WHERE id = $1", [trends[4]]);
    await q("DELETE FROM trend_term_link WHERE trend_id = $1 AND term_id = $2", [
      trends[4],
      vitrine,
    ]);
  }, 120_000);

  it("çıkarma, yayından kaldırma ve arşiv: koleksiyonlar silinmez", async () => {
    await open(`/yonetim/trendler/vitrinler/${vitrine}`);
    await dialog("Çıkar", "Çıkar");
    await until(
      page,
      `document.querySelector('[aria-labelledby=onizleme] section[data-count="1"]')`,
    );
    await dialog("Yayından kaldır", "Yayından kaldır");
    expect((await mine()).map((s) => s.id)).not.toContain(`${TAG}-ev`);
    await open(`/yonetim/trendler/vitrinler/${vitrine}`);
    await dialog("Yayınla", "Yayınla");
    await dialog("Arşivle", "Arşivle");
    await until(page, "document.body.innerText.includes('Arşivden çıkar')");
    expect((await mine()).map((s) => s.id)).not.toContain(`${TAG}-ev`);
    const count = await q<{ n: string }>("SELECT count(*) AS n FROM trend WHERE slug LIKE $1", [
      `${TAG}-%`,
    ]);
    expect(Number(count[0]?.n)).toBe(TITLES.length);
    for (const i of trends.keys()) {
      expect(
        await pub.evaluate<boolean>(
          `Boolean(document.querySelector('#trend-all a[href="/trendler/${slugOf(i)}"]'))`,
        ),
      ).toBe(true);
    }
    const audit = await q<{ action: string }>(
      "SELECT DISTINCT action FROM admin_audit_event WHERE actor_user_id = $1 AND action LIKE 'trend_showcases.%'",
      [adminId],
    );
    expect(audit).toHaveLength(6);
  }, 120_000);
});
