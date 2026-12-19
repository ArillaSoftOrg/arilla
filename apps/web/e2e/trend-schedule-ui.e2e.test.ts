/**
 * Trend yayın takvimi (karar 0319) — gerçek başsız Chrome (CDP), çalışan `next dev/start`'a.
 * Sunucu ve test AYNI izole yerel DB'yi kullanmalı; sunucu `PRODUCT_ACCESS=open`,
 * `TRENDS_TERM_READ=on`, `APP_URL=<E2E_BASE_URL>` ve `TRENDS_SCHEDULE_POLICY=<E2E_POLICY>` ile açılır.
 *
 *   E2E_POLICY=off|on E2E_BASE_URL=http://127.0.0.1:3412 E2E_SHOT_DIR=/yol \
 *     pnpm --filter @arilla/web test:e2e trend-schedule-ui
 *
 * Kapsam: yönetim listesi (faz, görünürlük, uyarı, filtre), editörde gün bazlı giriş, ilgisiz alan
 * kaydında eski UTC tarihlerinin korunması, +1 yıl taşı, istemci doğrulaması, public liste/detay/noindex/
 * sitemap — bayrak açık ve kapalı.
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
const POLICY = process.env.E2E_POLICY === "on";
const CHROME = findChrome();
const SHOTS = process.env.E2E_SHOT_DIR;
const TAG = `ts${Date.now().toString(36)}`;
const REASON = "e2e takvim testi";

const owner = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await owner.query(text, params)).rows as T[];

let browser: Browser;
let admin: CdpPage;
const ids: Record<string, number> = {};
let adminToken = "";
const consent = encodeURIComponent(serializeConsent(rejectAll()));

async function openAs(token: string | null): Promise<CdpPage> {
  const p = await browser.newPage();
  await p.setCookie(BASE, "session", token ?? "");
  await p.setCookie(BASE, "cookie_consent", consent);
  await p.setViewport({ width: 1280, height: 900 });
  return p;
}
async function shot(p: CdpPage, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(
    join(SHOTS, `${POLICY ? "on" : "off"}-${name}.png`),
    Buffer.from(await p.screenshot(true), "base64"),
  );
}
async function until(p: CdpPage, expression: string, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await p.evaluate<boolean>(`Boolean(${expression})`)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`zaman aşımı: ${expression.slice(0, 140)}`);
}
const hydrated = (p: CdpPage) =>
  until(
    p,
    `(() => { const el = document.querySelector("form input"); return el && Object.keys(el).some((k) => k.startsWith("__reactProps")); })()`,
  );
const text = (p: CdpPage) => p.evaluate<string>("document.body.innerText");
const clickButton = async (p: CdpPage, label: string) => {
  // React durumu işlenene kadar (ör. gerekçe yazıldıktan sonra) düğme etkinleşmez: bekle.
  await until(
    p,
    `[...document.querySelector("input[type=date]").closest("form").querySelectorAll("button")].some((x) => x.textContent.trim() === ${JSON.stringify(label)} && !x.disabled)`,
    8_000,
  );
  await p.evaluate(
    `[...document.querySelectorAll("button")].find((x) => x.textContent.trim() === ${JSON.stringify(label)} && !x.disabled).click()`,
  );
};
/** i. gün girdisine (0 = ilk gün, 1 = son gün) React'in görebileceği biçimde değer yazar. */
const setDateAt = (p: CdpPage, index: number, value: string) =>
  p.evaluate(`(() => {
    const el = document.querySelectorAll("input[type=date]")[${index}];
    if (!el) throw new Error("gün girdisi yok");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
const setTitle = (p: CdpPage, value: string) =>
  p.evaluate(`(() => {
    const form = document.querySelector("input[type=date]").closest("form");
    const label = [...form.querySelectorAll("label")].find((l) => l.textContent.startsWith("Başlık"));
    const el = label?.querySelector("input");
    if (!el) throw new Error("başlık alanı yok");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
const dateInputs = (p: CdpPage) =>
  p.evaluate<string[]>(`[...document.querySelectorAll("input[type=date]")].map((i) => i.value)`);
/** Gerekçe alanı: formdaki son metin girdisi etiketiyle bulunur. */
const setReason = (p: CdpPage) =>
  p.evaluate(`(() => {
    const form = document.querySelector("input[type=date]").closest("form");
    const label = [...form.querySelectorAll("label")].find((l) => /Gerekçe/i.test(l.textContent));
    const el = label?.querySelector("input,textarea") ?? (label?.htmlFor && document.getElementById(label.htmlFor));
    if (!el) throw new Error("gerekçe alanı yok");
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(REASON)});
    el.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
async function eventually(check: () => Promise<boolean>, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("zaman aşımı: DB'ye yansımadı");
}
const dates = async (key: string) =>
  (
    await q<{ f: string | null; u: string | null }>(
      `SELECT to_char(active_from AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS f,
              to_char(active_until AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS u
         FROM trend WHERE id = $1`,
      [ids[key]],
    )
  )[0];
const title = (key: string) => `Takvim ${TAG} ${key}`;

const CASES: Record<string, [string, string, string | null, string | null, boolean]> = {
  bitmis: ["published", "seasonal", "2026-08-15T00:00:00Z", "2026-10-31T00:00:00Z", true],
  yaklasan: ["published", "seasonal", "2027-04-15T00:00:00Z", "2027-09-30T00:00:00Z", false],
  sezonda: ["published", "seasonal", "2026-12-01T00:00:00Z", "2027-03-01T00:00:00Z", false],
  takvimsiz: ["published", "seasonal", null, null, false],
  taslak: ["draft", "seasonal", "2026-08-15T00:00:00Z", "2026-10-31T00:00:00Z", false],
  kampanya: ["published", "campaign", "2026-10-20T00:00:00Z", "2026-11-12T00:00:00Z", false],
  kalici: ["published", "evergreen", null, null, false],
};

beforeAll(async () => {
  if (!CHROME) return;
  const u = await q<{ id: string }>(
    "INSERT INTO app_user (email, role) VALUES ($1, 'admin') RETURNING id",
    [`${TAG}-admin@test.local`],
  );
  adminToken = generateRawToken();
  await q(
    `INSERT INTO session (user_id, token_hash, expires_at, created_at)
     VALUES ($1, $2, now() + interval '4 hours', now())`,
    [u[0]?.id, hashToken(adminToken)],
  );
  const products: number[] = [];
  for (let i = 0; i < 4; i++) {
    const p = await q<{ id: string }>(
      `INSERT INTO product (slug, title, primary_image_url, min_price, in_stock_count, offer_count)
       VALUES ($1, $2, 'https://img.test.example/p.jpg', 10000, 1, 1) RETURNING id`,
      [`${TAG}-p${i}`, `Ürün ${TAG} ${i}`],
    );
    products.push(Number(p[0]?.id));
  }
  for (const [key, [status, type, from, until, featured]] of Object.entries(CASES)) {
    const t = await q<{ id: string }>(
      `INSERT INTO trend (slug, title, description, category, status, trend_type, featured, curation, active_from, active_until)
       VALUES ($1, $2, 'Açıklama.', 'moda', $3, $4, $5, 'manual', $6, $7) RETURNING id`,
      [`${TAG}-${key}`, title(key), status, type, featured, from, until],
    );
    ids[key] = Number(t[0]?.id);
    for (const [order, productId] of products.entries()) {
      await q("INSERT INTO trend_product (trend_id, product_id, sort_order) VALUES ($1,$2,$3)", [
        ids[key],
        productId,
        order,
      ]);
    }
  }
  browser = await Browser.launch(CHROME);
  admin = await openAs(adminToken);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  const list = Object.values(ids);
  if (list.length > 0) {
    await q("DELETE FROM admin_audit_event WHERE target_type = 'trend' AND target_id = ANY($1)", [
      list.map(String),
    ]);
    await q("DELETE FROM trend WHERE id = ANY($1)", [list]);
  }
  await q("DELETE FROM product WHERE slug LIKE $1", [`${TAG}%`]);
  await q("DELETE FROM session WHERE user_id IN (SELECT id FROM app_user WHERE email = $1)", [
    `${TAG}-admin@test.local`,
  ]);
  await q("DELETE FROM app_user WHERE email = $1", [`${TAG}-admin@test.local`]);
  await owner.end();
});

const run = CHROME ? describe : describe.skip;
run(`trend yayın takvimi (politika ${POLICY ? "AÇIK" : "KAPALI"})`, () => {
  it("yönetim listesi: faz, görünürlük, uyarı ve politika durumu ayrı gösterilir", async () => {
    await admin.goto(`${BASE}/yonetim/trendler`);
    await until(admin, `document.body.innerText.includes(${JSON.stringify(title("bitmis"))})`);
    const t = await text(admin);
    expect(t).toContain(POLICY ? "Takvim politikası AÇIK" : "Takvim politikası KAPALI");
    expect(t).toContain("Sezon dışı");
    expect(t).toContain("Yaklaşıyor");
    expect(t).toContain("Yayında ama takvimi bitti.");
    expect(t).toContain("Takvimsiz");
    expect(t).toContain("Taslak ama takvimi çoktan bitti");
    expect(t).toContain("Sezonluk ama takvimi yok");
    expect(t).toContain("15 Ağu 2026 – 31 Eki 2026");
    if (POLICY) {
      expect(t).toContain("Listede değil (takvim)");
      expect(t).not.toContain("Politika açılınca listeden çıkar");
    } else {
      expect(t).toContain("Politika açılınca listeden çıkar");
      expect(t).not.toContain("Listede değil (takvim)");
    }
    await shot(admin, "admin-list");
  });

  it("filtreler: takvim fazı ve uyarılı", async () => {
    await admin.goto(`${BASE}/yonetim/trendler?takvim=bitti`);
    await until(admin, `document.body.innerText.includes(${JSON.stringify(title("bitmis"))})`);
    let t = await text(admin);
    expect(t).toContain(title("taslak"));
    expect(t).toContain(title("kampanya"));
    expect(t).not.toContain(title("sezonda"));
    expect(t).not.toContain(title("yaklasan"));
    await admin.goto(`${BASE}/yonetim/trendler?takvim=yaklasan`);
    await until(admin, `document.body.innerText.includes(${JSON.stringify(title("yaklasan"))})`);
    t = await text(admin);
    expect(t).not.toContain(title("bitmis"));
    await admin.goto(`${BASE}/yonetim/trendler?takvim=uyari`);
    await until(admin, `document.body.innerText.includes(${JSON.stringify(title("takvimsiz"))})`);
    t = await text(admin);
    expect(t).not.toContain(title("kalici"));
    expect(t).not.toContain(title("sezonda"));
  });

  it("editör: gün bazlı değerler, eski kayıt notu; ilgisiz alan kaydı tarihleri DEĞİŞTİRMEZ", async () => {
    await admin.goto(`${BASE}/yonetim/trendler/${ids.bitmis}`);
    await hydrated(admin);
    expect(await dateInputs(admin)).toEqual(["2026-08-15", "2026-10-31"]);
    const t = await text(admin);
    expect(t).toContain("Takvim uyarıları");
    expect(t).toContain("eski saatli kayıt");
    expect(t).toContain("Europe/Istanbul");
    expect(t).toContain(
      POLICY
        ? "Takvim politikası açık"
        : "Takvim politikası KAPALI: bu tarihler şu an public listeleri etkilemez",
    );
    await shot(admin, "editor-legacy");
    const before = await dates("bitmis");
    await setTitle(admin, `${title("bitmis")} (düzenlendi)`);
    await setReason(admin);
    await clickButton(admin, "Kaydet");
    await eventually(
      async () =>
        (
          await q<{ t: string }>("SELECT title AS t FROM trend WHERE id=$1", [ids.bitmis])
        )[0]?.t.includes("düzenlendi") ?? false,
    );
    expect(await dates("bitmis")).toEqual(before);
    expect(before).toEqual({ f: "2026-08-15T00:00:00Z", u: "2026-10-31T00:00:00Z" });
  });

  it("editör: son gün dahil, Istanbul sınırına yazılır; +1 yıl taşı; sayfa yenilenince aynı günler", async () => {
    await admin.goto(`${BASE}/yonetim/trendler/${ids.sezonda}`);
    await hydrated(admin);
    // Son gün 31 Mart 2027 (dahil) -> bitiş 1 Nisan 00:00 TSİ = 31 Mart 21:00Z.
    await setDateAt(admin, 0, "2026-12-01");
    const inputs = await dateInputs(admin);
    expect(inputs[0]).toBe("2026-12-01"); // 00:00Z 1 Aralık = 03:00 TSİ aynı gün
    await setDateAt(admin, 1, "2027-03-31");
    await setReason(admin);
    await clickButton(admin, "Kaydet");
    await eventually(async () => (await dates("sezonda"))?.u === "2027-03-31T21:00:00Z");
    // İlk gün dokunulmadı: kayıtlı an korunur (eski UTC).
    expect((await dates("sezonda"))?.f).toBe("2026-12-01T00:00:00Z");
    await admin.goto(`${BASE}/yonetim/trendler/${ids.sezonda}`);
    await hydrated(admin);
    expect(await dateInputs(admin)).toEqual(["2026-12-01", "2027-03-31"]);

    await admin.goto(`${BASE}/yonetim/trendler/${ids.yaklasan}`);
    await hydrated(admin);
    await clickButton(admin, "Tarihleri +1 yıl taşı");
    expect(await dateInputs(admin)).toEqual(["2028-04-15", "2028-09-30"]);
    expect(await text(admin)).toContain("15 Nis 2028 günü 00:00'dan itibaren listelenir");
    await setReason(admin);
    await clickButton(admin, "Kaydet");
    await eventually(async () => (await dates("yaklasan"))?.u === "2028-09-30T21:00:00Z");
    expect((await dates("yaklasan"))?.f).toBe("2028-04-14T21:00:00Z");
    await shot(admin, "editor-shifted");
  });

  it("istemci doğrulaması: ters aralık ve kampanyada eksik gün kaydı engeller", async () => {
    await admin.goto(`${BASE}/yonetim/trendler/${ids.kampanya}`);
    await hydrated(admin);
    const before = await dates("kampanya");
    await setDateAt(admin, 0, "");
    await until(
      admin,
      `document.body.innerText.includes("Kampanya için başlangıç ve bitiş günü zorunlu")`,
    );
    await setReason(admin);
    await clickButton(admin, "Kaydet");
    await until(admin, `document.querySelector("[role=alert]")`);
    expect(await dates("kampanya")).toEqual(before);
    await admin.goto(`${BASE}/yonetim/trendler/${ids.sezonda}`);
    await hydrated(admin);
    await setDateAt(admin, 0, "2028-01-01");
    await until(
      admin,
      `document.body.innerText.includes("Başlangıç günü bitiş gününden sonra olamaz")`,
    );
  });

  it("duyarlı düzen: 375/768/1280 px'te takvim alanları taşmaz ve kullanılabilir", async () => {
    for (const width of [375, 768, 1280]) {
      await admin.setViewport({ width, height: 900 });
      await admin.goto(`${BASE}/yonetim/trendler/${ids.sezonda}`);
      await hydrated(admin);
      const m = await admin.evaluate<{
        page: number;
        view: number;
        fieldsetRight: number;
        inputs: { right: number; width: number; height: number }[];
        button: { right: number; height: number };
      }>(`(() => {
        const fs = document.querySelector("input[type=date]").closest("fieldset");
        const rect = (el) => el.getBoundingClientRect();
        const btn = [...fs.querySelectorAll("button")].find((b) => b.textContent.includes("+1 yıl"));
        return {
          page: document.documentElement.scrollWidth,
          view: window.innerWidth,
          fieldsetRight: rect(fs).right,
          inputs: [...fs.querySelectorAll("input[type=date]")].map((i) => ({ right: rect(i).right, width: rect(i).width, height: rect(i).height })),
          button: { right: rect(btn).right, height: rect(btn).height },
        };
      })()`);
      expect(m.page, `${width}px sayfa yatay taşması`).toBeLessThanOrEqual(m.view);
      expect(m.fieldsetRight, `${width}px takvim alanı`).toBeLessThanOrEqual(m.view);
      for (const input of m.inputs) {
        expect(input.right).toBeLessThanOrEqual(m.view);
        expect(input.width).toBeGreaterThan(100);
        expect(input.height).toBeGreaterThanOrEqual(36);
      }
      expect(m.button.right).toBeLessThanOrEqual(m.view);
      expect(m.button.height).toBeGreaterThanOrEqual(36);
      await shot(admin, `editor-${width}`);

      await admin.goto(`${BASE}/yonetim/trendler?takvim=uyari`);
      await until(admin, `document.body.innerText.includes(${JSON.stringify(title("takvimsiz"))})`);
      const l = await admin.evaluate<{ page: number; view: number; tabs: number }>(`(() => {
        const bar = document.querySelector("[aria-label=Takvim]");
        return { page: document.documentElement.scrollWidth, view: window.innerWidth, tabs: bar ? bar.getBoundingClientRect().right : -1 };
      })()`);
      expect(l.page, `${width}px liste sayfa taşması`).toBeLessThanOrEqual(l.view);
      expect(l.tabs, `${width}px takvim sekmeleri`).toBeGreaterThan(0);
      expect(l.tabs).toBeLessThanOrEqual(l.view);
      await shot(admin, `list-${width}`);
    }
    await admin.setViewport({ width: 1280, height: 900 });
  });

  it("public: liste, detay, noindex ve sitemap bayrak durumuna uyar", async () => {
    // Çerez deposu sekmeler arasında ortak: anonim ziyaretçi için oturum çerezi boşaltılır.
    const pub = admin;
    await pub.setCookie(BASE, "session", "");
    await pub.goto(`${BASE}/trendler`);
    await until(pub, `document.body.textContent.includes(${JSON.stringify(title("kalici"))})`);
    // "Tüm koleksiyonlar" kapalı açılır bölümde olabilir: görünmeyen metin de sayılır.
    const list = await pub.evaluate<string>("document.body.textContent");
    expect(list).toContain(title("kalici"));
    expect(list).toContain(title("sezonda"));
    expect(list).toContain(title("takvimsiz"));
    if (POLICY) {
      for (const key of ["bitmis", "yaklasan", "kampanya"]) expect(list).not.toContain(title(key));
    } else {
      for (const key of ["bitmis", "yaklasan", "kampanya"]) expect(list).toContain(title(key));
    }
    await shot(pub, "public-list");

    const robots = (p: CdpPage) =>
      p.evaluate<string | null>(`document.querySelector('meta[name=robots]')?.content ?? null`);
    for (const [key, noindex, note] of [
      ["bitmis", false, "Bu koleksiyonun sezonu sona erdi"],
      ["yaklasan", true, "Bu koleksiyon 15 Nisan 2028 tarihinde yayına girecek."],
      ["kampanya", true, "Bu kampanya sona erdi"],
      ["sezonda", false, null],
    ] as const) {
      await pub.goto(`${BASE}/trendler/${TAG}-${key}`);
      await until(pub, `document.querySelector("h1")`);
      const t = await text(pub);
      expect(t, key).toContain(title(key)); // doğrudan adres her zaman 200
      const r = await robots(pub);
      expect(r?.includes("noindex") ?? false, `${key} noindex`).toBe(POLICY && noindex);
      expect(t.includes(note ?? "\u0000"), `${key} not`).toBe(POLICY && note !== null);
      if (key === "bitmis") await shot(pub, "detail-ended");
    }

    const res = await pub.evaluate<string>(`fetch("/sitemap-sayfalar.xml").then((r) => r.text())`);
    const inMap = (key: string) => res.includes(`/trendler/${TAG}-${key}`);
    expect(inMap("kalici") && inMap("sezonda") && inMap("takvimsiz")).toBe(true);
    expect(inMap("bitmis")).toBe(true); // biten sezonluk: SEO korunur
    expect(inMap("yaklasan")).toBe(!POLICY);
    expect(inMap("kampanya")).toBe(!POLICY);
  });
});
