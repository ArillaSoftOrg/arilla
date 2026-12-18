/**
 * `/trendler` dinamik kategori/tema okuma yolu (karar 0317, F3) — gerçek başsız Chrome (CDP) ile.
 * Sunucu `TRENDS_TERM_READ=on` ile ve test AYNI izole yerel DB'yle (DATABASE_URL, DATABASE_URL_OWNER)
 * çalışmalıdır; uzak adres görülürse test durur.
 *
 *   E2E_BASE_URL=http://127.0.0.1:3412 E2E_SHOT_DIR=/yol pnpm --filter @arilla/web test:e2e trend-public-ui
 *
 * Kapsam: gerçek yönetim ekranından kategori/tema oluşturma, atama, gizleme ve sıralamanın herkese açık
 * sayfaya yansıması; 1440/820/390 px, açık/koyu, sekme kaydırma, klavye ve yatay taşma.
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
const TAG = `tp${Date.now().toString(36)}`;
const REASON = "e2e ekran testi";

const owner = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await owner.query(text, params)).rows as T[];

let browser: Browser;
let page: CdpPage;
let pub: CdpPage;
let adminToken = "";
const trendIds: Record<string, number> = {};

const consent = encodeURIComponent(serializeConsent(rejectAll()));
async function openAs(token: string | null): Promise<CdpPage> {
  const p = await browser.newPage();
  // Çerez deposu sekmeler arasında ortaktır: anonim için oturum çerezi boşaltılır.
  await p.setCookie(BASE, "session", token ?? "");
  await p.setCookie(BASE, "cookie_consent", consent);
  await p.setViewport({ width: 1440, height: 900 });
  return p;
}

async function shot(p: CdpPage, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await p.screenshot(true), "base64"));
}
async function until(p: CdpPage, expression: string, ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await p.evaluate<boolean>(`Boolean(${expression})`)) return;
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`zaman aşımı: ${expression.slice(0, 120)}`);
}
/** Sunucu çıktısı değil, React bağlanmış (hidrate) form: değerler yarışmasın. */
const hydrated = (p: CdpPage) =>
  until(
    p,
    `(() => { const el = document.querySelector("[data-testid=classification-picker] select, dialog button, form input");
      return el && Object.keys(el).some((k) => k.startsWith("__reactProps")); })()`,
  );
/** Denetlenen girdiye React'in görebileceği biçimde değer yazar. */
const setValue = (p: CdpPage, selector: string, value: string) =>
  p.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) throw new Error("öğe yok: ${selector.replace(/"/g, "'")}");
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  })()`);
const clickEl = (p: CdpPage, selector: string) =>
  p.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) throw new Error("öğe yok: ${selector.replace(/"/g, "'")}"); el.click(); })()`);
const clickButton = (p: CdpPage, label: string, scope = "document") =>
  p.evaluate(`(() => {
    const b = [...${scope}.querySelectorAll("button")].find((x) => x.textContent.trim() === ${JSON.stringify(label)} && !x.disabled);
    if (!b) throw new Error("düğme yok: ${label}"); b.click(); })()`);
const termId = async (slug: string) =>
  Number((await q<{ id: string }>("SELECT id FROM trend_term WHERE slug = $1", [slug]))[0]?.id);
const FORM = `document.querySelector('[data-testid=classification-picker]').closest("form")`;
const fieldByLabel = (label: string) =>
  `[...${FORM}.querySelectorAll("label")].find((l) => l.textContent.includes(${JSON.stringify(label)}))`;
async function setLabeled(p: CdpPage, label: string, value: string) {
  await p.evaluate(`(() => {
    const el = ${fieldByLabel(label)}?.querySelector("input,textarea,select");
    if (!el) throw new Error("alan yok: ${label}");
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  })()`);
}

/** Terim satırındaki "Değiştir" düğmesiyle diyaloğu açar ve işlemi (radyo etiketi) seçer. */
async function rowOp(p: CdpPage, slug: string, opText: string) {
  await p.evaluate(`(() => {
    const row = [...document.querySelectorAll("tr, [role=row]")].find((r) => r.textContent.includes(${JSON.stringify(slug)}) && r.querySelector("button"));
    const b = [...row.querySelectorAll("button")].find((x) => x.textContent.trim() === "Değiştir");
    if (!b) throw new Error("satır düğmesi yok: ${slug}"); b.click(); })()`);
  await until(p, "document.querySelector('dialog[open]')");
  await p.evaluate(`(() => {
    const l = [...document.querySelector("dialog[open]").querySelectorAll("label")].find((x) => x.textContent.includes(${JSON.stringify(opText)}));
    if (!l) throw new Error("işlem yok: ${opText}"); (l.querySelector("input") ?? l).click(); })()`);
}
async function applyDialog(p: CdpPage) {
  await setValue(p, "dialog[open] textarea[name=reason]", REASON);
  await clickButton(p, "Uygula", `document.querySelector("dialog[open]")`);
  await until(p, "!document.querySelector('dialog[open]')");
}

interface PublicView {
  tabs: string[];
  selected: string;
  sections: string[];
  rails: Record<string, string[]>;
  tabHrefs: Record<string, string[]>;
  allCount: number;
}
async function readPublic(p: CdpPage): Promise<PublicView> {
  await p.goto(`${BASE}/trendler`);
  await until(p, "document.querySelector('[role=tablist]')");
  return p.evaluate<PublicView>(`(() => {
    const slugs = (el) => [...el.querySelectorAll("a[href^='/trendler/']")].map((a) => a.getAttribute("href").slice(10));
    const tabs = [...document.querySelectorAll("[role=tab]")];
    const sections = [...document.querySelectorAll("section[id^=trend-tema-]")].filter((s) => !s.id.endsWith("-baslik"));
    const tabHrefs = {};
    for (const t of tabs) tabHrefs[t.textContent.trim()] = slugs(document.getElementById(t.getAttribute("aria-controls")));
    return {
      tabs: tabs.map((t) => t.textContent.trim()),
      selected: tabs.find((t) => t.getAttribute("aria-selected") === "true")?.textContent.trim() ?? "",
      sections: sections.map((s) => s.id),
      rails: Object.fromEntries(sections.map((s) => [s.id, slugs(s)])),
      tabHrefs,
      allCount: slugs(document.getElementById("trend-all")).length,
    };
  })()`);
}

beforeAll(async () => {
  if (!CHROME) return;
  const u = await q<{ id: string }>(
    "INSERT INTO app_user (email, role) VALUES ($1, 'admin') RETURNING id",
    [`${TAG}-admin@test.local`],
  );
  adminToken = generateRawToken();
  await q(
    "INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '4 hours')",
    [u[0]?.id, hashToken(adminToken)],
  );
  const brand = await q<{ id: string }>(
    "INSERT INTO brand (slug, name, name_norm) VALUES ($1,'M','m') RETURNING id",
    [`${TAG}-b`],
  );
  const products: number[] = [];
  for (let i = 0; i < 5; i++) {
    const r = await q<{ id: string }>(
      `INSERT INTO product (slug, title, brand_id, primary_image_url, min_price, in_stock_count, offer_count)
       VALUES ($1,$2,$3,'https://img.test.example/p.jpg',$4,1,2) RETURNING id`,
      [`${TAG}-p${i}`, `Ürün ${i}`, brand[0]?.id, 10_000 + i],
    );
    products.push(Number(r[0]?.id));
  }
  let order = 100;
  const mk = async (
    key: string,
    o: { category?: string; type?: string; featured?: boolean } = {},
  ) => {
    const r = await q<{ id: string }>(
      `INSERT INTO trend (slug, title, description, category, trend_type, status, featured, sort_order)
       VALUES ($1,$2,'Açıklama','${o.category ?? "genel"}','${o.type ?? "evergreen"}','published',$3,$4) RETURNING id`,
      [`${TAG}-${key}`, `${TAG} ${key}`, o.featured ?? false, order++],
    );
    const id = Number(r[0]?.id);
    trendIds[key] = id;
    for (const [i, p] of products.entries())
      await q("INSERT INTO trend_product (trend_id, product_id, sort_order) VALUES ($1,$2,$3)", [
        id,
        p,
        i,
      ]);
    return id;
  };
  const link = async (key: string, slug: string, role: "primary" | "secondary" | "member") => {
    await q(
      `INSERT INTO trend_term_link (trend_id, term_id, kind, role, sort_order, source)
       SELECT $1, id, kind, $3, 0, 'editor' FROM trend_term WHERE slug = $2`,
      [trendIds[key], slug, role],
    );
  };
  await mk("one", { featured: true });
  // Her seeded kategoriye bir koleksiyon (12 sekme: yatay kaydırma sınanır). Bağlar tetikleyiciyle eski
  // sütundan yazılmaz; kategori bağı doğrudan (sahipli) yazılır.
  const cats = await q<{ slug: string }>(
    "SELECT slug FROM trend_term WHERE kind = 'category' ORDER BY sort_order",
  );
  for (const c of cats) {
    await mk(`c-${c.slug}`);
    await q("DELETE FROM trend_term_link WHERE trend_id = $1", [trendIds[`c-${c.slug}`]]);
    await link(`c-${c.slug}`, c.slug, "primary");
  }
  await mk("student", { category: "ogrenci", type: "seasonal" }); // Öğrenci + Sezonluk üyesi (tetikleyici)
  await mk("seasonal", { type: "campaign" }); // yalnız Sezonluk
  await mk("orphan", { category: "moda" });
  await q("DELETE FROM trend_term_link WHERE trend_id = $1", [trendIds.orphan]); // bilinçli kategorisiz
  await mk("target"); // yönetim ekranından atanacak
  browser = await Browser.launch(CHROME);
  page = await openAs(adminToken);
  pub = await openAs(adminToken);
}, 120_000);

afterAll(async () => {
  await browser?.close();
  // Test yalıtımı: bu dosyanın bilerek ürettiği koleksiyonlar (sahipsiz/sapmalı fixture'lar dahil)
  // başka e2e dosyasının eşdeğerlik denetimini kirletmesin. Yalnız bu çalıştırmanın TAG'li satırları silinir;
  // ilişki ve sahiplik kayıtları ON DELETE CASCADE ile gider. İddialar gevşetilmez.
  if (CHROME) {
    await owner.query("DELETE FROM trend WHERE slug LIKE $1", [`${TAG}-%`]);
  }
  await owner.end();
});

const pubHydrated = () =>
  until(
    pub,
    `Object.keys(document.querySelector("[role=tab]")).some((k) => k.startsWith("__reactProps"))`,
  );
const label = (slug: string) =>
  q<{ label: string }>("SELECT label FROM trend_term WHERE slug = $1", [slug]).then(
    (r) => r[0]?.label ?? "",
  );

describe.skipIf(!CHROME)("/trendler dinamik okuma (gerçek tarayıcı)", () => {
  it("başlangıç: Öne Çıkanlar + 12 kategori sekmesi sort_order sırasında; temalar sort_order, tekilleştirme dedupe_rank", async () => {
    const v = await readPublic(pub);
    const cats = await q<{ label: string }>(
      "SELECT label FROM trend_term WHERE kind='category' ORDER BY sort_order, id",
    );
    expect(v.tabs).toEqual(["Öne Çıkanlar", ...cats.map((c) => c.label)]);
    expect(v.selected).toBe("Öne Çıkanlar");
    // Bölüm sırası sort_order (Sezonluk 10 < Öğrenci 20); Öğrenci+Sezonluk üyesi koleksiyon dedupe_rank ile Öğrenci'de
    expect(v.sections).toEqual(["trend-tema-sezonluk", "trend-tema-ogrenci"]);
    expect(v.rails["trend-tema-ogrenci"]).toContain(`${TAG}-student`);
    expect(v.rails["trend-tema-sezonluk"]).not.toContain(`${TAG}-student`);
    expect(v.rails["trend-tema-sezonluk"]).toContain(`${TAG}-seasonal`);
    // bilinçli kategorisiz: hiçbir sekmede yok (eski category = moda'ya düşmez), Tüm koleksiyonlar'da var
    for (const hrefs of Object.values(v.tabHrefs)) expect(hrefs).not.toContain(`${TAG}-orphan`);
    expect(v.allCount).toBe(Object.keys(trendIds).length);
  });

  it("yönetimden kategori + tema oluştur, ata, ikincil ekle: herkese açık sayfaya yansır", async () => {
    await page.goto(`${BASE}/yonetim/trendler/terimler`);
    await until(page, "document.body.innerText.includes('Kategoriler')");
    await hydrated(page);
    await clickButton(page, "Yeni kategori");
    await until(page, "document.querySelector('dialog[open]')");
    await setValue(page, "dialog[open] input[name=label]", `${TAG} Yeni Kat`);
    await setValue(page, "dialog[open] input[name=slug]", `${TAG}-yeni-kat`);
    await setValue(page, "dialog[open] textarea[name=reason]", REASON);
    await clickButton(page, "Oluştur", `document.querySelector("dialog[open]")`);
    await until(page, "!document.querySelector('dialog[open]')");
    await clickButton(page, "Yeni tema");
    await until(page, "document.querySelector('dialog[open]')");
    await setValue(page, "dialog[open] input[name=label]", `${TAG} Yeni Tema`);
    await setValue(page, "dialog[open] input[name=slug]", `${TAG}-yeni-tema`);
    await setValue(page, "dialog[open] textarea[name=reason]", REASON);
    await clickButton(page, "Oluştur", `document.querySelector("dialog[open]")`);
    await until(page, "!document.querySelector('dialog[open]')");
    // boş terim herkese açık sayfada görünmez
    let v = await readPublic(pub);
    expect(v.tabs).not.toContain(`${TAG} Yeni Kat`);
    expect(v.sections).not.toContain(`trend-tema-${TAG}-yeni-tema`);
    // atama
    const [cat, theme, sec] = [
      await termId(`${TAG}-yeni-kat`),
      await termId(`${TAG}-yeni-tema`),
      await termId("hobi-eglence"),
    ];
    await page.goto(`${BASE}/yonetim/trendler/${trendIds.target}`);
    await until(page, "document.querySelector('[data-testid=classification-picker]')");
    await hydrated(page);
    await setValue(page, "select[name=primary]", String(cat));
    await clickEl(page, `input[name=secondary][value="${sec}"]`);
    await clickEl(page, `input[name=theme][value="${theme}"]`);
    await setLabeled(page, "Gerekçe", REASON);
    await page.evaluate(
      `(() => { const b = [...${FORM}.querySelectorAll("button")].find((x) => x.textContent.trim() === "Kaydet"); b.click(); })()`,
    );
    const t0 = Date.now();
    while (Date.now() - t0 < 15_000) {
      if (
        (
          await q("SELECT 1 FROM trend_term_link WHERE trend_id = $1 AND term_id = $2", [
            trendIds.target,
            cat,
          ])
        ).length
      )
        break;
      await new Promise((r) => setTimeout(r, 150));
    }
    v = await readPublic(pub);
    expect(v.tabs).toContain(`${TAG} Yeni Kat`);
    expect(v.tabHrefs[`${TAG} Yeni Kat`]).toEqual([`${TAG}-target`]);
    expect(v.tabHrefs[await label("hobi-eglence")]).toContain(`${TAG}-target`); // ikincil üyelik
    expect(v.sections).toContain(`trend-tema-${TAG}-yeni-tema`);
    expect(v.rails[`trend-tema-${TAG}-yeni-tema`]).toEqual([`${TAG}-target`]);
  });

  it("ana kategori üyeleri ikincillerden önce; yönetimden sıralama ve gizleme sayfaya yansır", async () => {
    // hobi-eglence sekmesinde: kendi ana üyesi (c-hobi-eglence) önce, ikincil üye (target) sonra
    let v = await readPublic(pub);
    const hobby = v.tabHrefs[await label("hobi-eglence")] ?? [];
    expect(hobby.indexOf(`${TAG}-c-hobi-eglence`)).toBeLessThan(hobby.indexOf(`${TAG}-target`));
    // sırala: yeni kategoriyi yukarı taşı (yönetim)
    await page.goto(`${BASE}/yonetim/trendler/terimler`);
    await until(page, "document.body.innerText.includes('Kategoriler')");
    await hydrated(page);
    const before = v.tabs.indexOf(`${TAG} Yeni Kat`);
    await rowOp(page, `${TAG}-yeni-kat`, "Sırada yukarı taşı");
    await applyDialog(page);
    v = await readPublic(pub);
    expect(v.tabs.indexOf(`${TAG} Yeni Kat`)).toBe(before - 1);
    // gizle (atamalar korunur, sayfada sekme yok); koleksiyon Tüm koleksiyonlar'da kalır
    await page.goto(`${BASE}/yonetim/trendler/terimler`);
    await until(page, "document.body.innerText.includes('Kategoriler')");
    await hydrated(page);
    await rowOp(page, "ev-yasam", "Gizle");
    await applyDialog(page);
    v = await readPublic(pub);
    expect(v.tabs).not.toContain(await label("ev-yasam"));
    expect(v.allCount).toBe(Object.keys(trendIds).length);
    expect(
      (
        await q(
          "SELECT 1 FROM trend_term_link l JOIN trend_term t ON t.id = l.term_id WHERE t.slug = 'ev-yasam'",
        )
      ).length,
    ).toBeGreaterThan(0);
    // tema gizle: şerit kalkar
    await page.goto(`${BASE}/yonetim/trendler/terimler`);
    await until(page, "document.body.innerText.includes('Temalar')");
    await hydrated(page);
    await rowOp(page, `${TAG}-yeni-tema`, "Gizle");
    await applyDialog(page);
    v = await readPublic(pub);
    expect(v.sections).not.toContain(`trend-tema-${TAG}-yeni-tema`);
    // Öncelik (dedupe_rank) yönetimden: Sezonluk 5 olunca Öğrenci+Sezonluk üyesi Sezonluk'a geçer, bölüm sırası aynı
    await page.goto(`${BASE}/yonetim/trendler/terimler`);
    await until(page, "document.body.innerText.includes('Temalar')");
    await hydrated(page);
    await rowOp(page, "sezonluk", "Tekilleştirme önceliğini değiştir");
    await setValue(page, "dialog[open] input[name=rank]", "5");
    await applyDialog(page);
    v = await readPublic(pub);
    // Öğrenci şeridinin tek üyesi Sezonluk'a geçti: boş tema artık çizilmez
    expect(v.sections).toEqual(["trend-tema-sezonluk"]);
    expect(v.rails["trend-tema-sezonluk"]).toContain(`${TAG}-student`);
  });

  it("tema açıklaması: yönetimden düzenle/kaldır herkese açık şeride yansır; sayaç, conflict, yoksa alan yok", async () => {
    const SEZ = "#trend-tema-sezonluk h2 + p";
    const pubText = async () => {
      await pub.goto(`${BASE}/trendler`);
      await until(pub, "document.querySelector('[role=tablist]')");
      return pub.evaluate<string | null>(
        `document.querySelector(${JSON.stringify(SEZ)})?.textContent ?? null`,
      );
    };
    const descOf = async () =>
      (
        await q<{ d: string | null }>(
          "SELECT description d FROM trend_term WHERE slug = 'sezonluk'",
        )
      )[0]?.d ?? null;
    // 0155 verisi: açıklama DB'den geliyor
    expect(await pubText()).toBe("Mevsime ve döneme göre seçilmiş koleksiyonlar.");
    await page.goto(`${BASE}/yonetim/trendler/terimler`);
    await until(page, "document.body.innerText.includes('Temalar')");
    await hydrated(page);
    expect(await page.evaluate<string>("document.body.innerText")).toContain("Açıklama");
    await rowOp(page, "sezonluk", "Açıklamayı değiştir");
    await until(page, "document.querySelector('dialog[open] textarea[name=description]')");
    expect(
      await page.evaluate<string>(
        `document.querySelector("dialog[open] textarea[name=description]").value`,
      ),
    ).toBe("Mevsime ve döneme göre seçilmiş koleksiyonlar.");
    expect(
      await page.evaluate<string>(
        `document.querySelector("dialog[open] [data-testid=description-counter]").textContent`,
      ),
    ).toMatch(/^46\/200/);
    await setValue(page, "dialog[open] textarea[name=description]", "E2E tema açıklaması");
    expect(
      await page.evaluate<string>(
        `document.querySelector("dialog[open] [data-testid=description-counter]").textContent`,
      ),
    ).toMatch(/^19\/200/);
    await shot(page, "30-tema-aciklama-dialog");
    await applyDialog(page);
    expect(await descOf()).toBe("E2E tema açıklaması");
    expect(await pubText()).toBe("E2E tema açıklaması");
    // bayat: arada başkası değiştirdi → conflict, değer korunur
    await page.goto(`${BASE}/yonetim/trendler/terimler`);
    await until(page, "document.body.innerText.includes('Temalar')");
    await hydrated(page);
    await rowOp(page, "sezonluk", "Açıklamayı değiştir");
    await setValue(page, "dialog[open] textarea[name=description]", "Çakışacak");
    await setValue(page, "dialog[open] textarea[name=reason]", REASON);
    await q("UPDATE trend_term SET description = 'Başkası yazdı' WHERE slug = 'sezonluk'");
    await clickButton(page, "Uygula", `document.querySelector("dialog[open]")`);
    await until(page, "document.querySelector('dialog[open] [role=alert]')");
    expect(await descOf()).toBe("Başkası yazdı");
    await page.evaluate(`document.querySelector("dialog[open]")?.close()`);
    // kaldır: boş → NULL; herkese açık sayfada alt metin YOK (yer tutucu yok)
    await page.goto(`${BASE}/yonetim/trendler/terimler`);
    await until(page, "document.body.innerText.includes('Temalar')");
    await hydrated(page);
    await rowOp(page, "sezonluk", "Açıklamayı değiştir");
    await setValue(page, "dialog[open] textarea[name=description]", "   ");
    await applyDialog(page);
    expect(await descOf()).toBeNull();
    expect(await pubText()).toBeNull();
    expect(await pub.evaluate<boolean>(`!!document.querySelector("#trend-tema-sezonluk h2")`)).toBe(
      true,
    );
    await shot(pub, "31-tema-aciklamasiz");
    // yeni tema oluşturma diyaloğunda açıklama + sayaç; kategoride alan yok
    await page.goto(`${BASE}/yonetim/trendler/terimler`);
    await until(page, "document.body.innerText.includes('Kategoriler')");
    await hydrated(page);
    await clickButton(page, "Yeni kategori");
    await until(page, "document.querySelector('dialog[open]')");
    expect(
      await page.evaluate<boolean>(
        `!!document.querySelector("dialog[open] textarea[name=description]")`,
      ),
    ).toBe(false);
    await page.evaluate(`document.querySelector("dialog[open]")?.close()`);
    await clickButton(page, "Yeni tema");
    await until(page, "document.querySelector('dialog[open] textarea[name=description]')");
    await setValue(page, "dialog[open] input[name=label]", `${TAG} Açıklamalı Tema`);
    await setValue(page, "dialog[open] input[name=slug]", `${TAG}-aciklamali`);
    await setValue(page, "dialog[open] textarea[name=description]", "Oluşturmada verilen açıklama");
    await setValue(page, "dialog[open] textarea[name=reason]", REASON);
    await clickButton(page, "Oluştur", `document.querySelector("dialog[open]")`);
    await until(page, "!document.querySelector('dialog[open]')");
    expect(
      (
        await q<{ d: string }>("SELECT description d FROM trend_term WHERE slug = $1", [
          `${TAG}-aciklamali`,
        ])
      )[0]?.d,
    ).toBe("Oluşturmada verilen açıklama");
    await q("UPDATE trend_term SET description = NULL WHERE slug = 'sezonluk'");
  }, 120_000);

  it("görsel/erişilebilirlik: 1440, 820, 390 px; açık/koyu; sekme kaydırma; klavye; yatay taşma yok", async () => {
    // ev-yasam gizlendi; sekme sayısı yine taşma için yeterli (12 sekme)
    const sizes: [number, number][] = [
      [1440, 900],
      [820, 1100],
      [390, 844],
    ];
    for (const [w, h] of sizes) {
      for (const scheme of ["light", "dark"] as const) {
        await pub.setViewport({ width: w, height: h });
        await pub.setColorScheme(scheme);
        await pub.goto(`${BASE}/trendler`);
        await until(pub, "document.querySelector('[role=tablist]')");
        const m = await pub.evaluate<{
          doc: number;
          inner: number;
          list: number;
          client: number;
        }>(`({
          doc: document.documentElement.scrollWidth, inner: window.innerWidth,
          list: document.querySelector("[role=tablist]").scrollWidth, client: document.querySelector("[role=tablist]").clientWidth })`);
        expect(m.doc).toBeLessThanOrEqual(m.inner + 1); // sayfa yatay taşmaz
        if (w <= 820) expect(m.list).toBeGreaterThan(m.client); // sekmeler kendi içinde kaydırılır
        await shot(pub, `20-trendler-${w}-${scheme}`);
      }
    }
    // klavye: seçili sekme Tab sırasında; End son sekmeyi seçer ve görünür alana kaydırır; Home başa döner
    await pub.setViewport({ width: 390, height: 844 });
    await pub.setColorScheme("light");
    await pub.goto(`${BASE}/trendler`);
    await until(pub, "document.querySelector('[role=tablist]')");
    await pubHydrated();
    const tabindexes = await pub.evaluate<string[]>(
      `[...document.querySelectorAll("[role=tab]")].map((t) => t.getAttribute("tabindex"))`,
    );
    expect(tabindexes.filter((x) => x === "0")).toHaveLength(1);
    const key = (k: string) =>
      pub.evaluate(
        `(() => { const t = document.querySelector("[role=tab][aria-selected=true]"); t.focus(); t.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(k)}, bubbles: true })); })()`,
      );
    await key("End");
    await until(
      pub,
      `[...document.querySelectorAll("[role=tab]")].at(-1).getAttribute("aria-selected") === "true"`,
    );
    await new Promise((r) => setTimeout(r, 500));
    const visible = await pub.evaluate<boolean>(`(() => {
      const list = document.querySelector("[role=tablist]").getBoundingClientRect();
      const last = [...document.querySelectorAll("[role=tab]")].at(-1).getBoundingClientRect();
      return last.left >= list.left - 1 && last.right <= list.right + 1; })()`);
    expect(visible).toBe(true);
    expect(
      await pub.evaluate<boolean>(
        `document.activeElement === [...document.querySelectorAll("[role=tab]")].at(-1)`,
      ),
    ).toBe(true);
    await shot(pub, "21-sekme-kaydirma-390");
    // sonda: yalniz bastan (start) solar
    expect(
      await pub.evaluate<string>(`document.querySelector("[role=tablist]").dataset.fade`),
    ).toBe("start");
    await key("Home");
    await new Promise((r) => setTimeout(r, 500));
    expect(
      await pub.evaluate<string>(`document.querySelector("[role=tablist]").dataset.fade`),
    ).toBe("end");
    // ortada: iki yon
    await pub.evaluate(
      `(() => { const l = document.querySelector("[role=tablist]"); l.scrollLeft = (l.scrollWidth - l.clientWidth) / 2; })()`,
    );
    await until(pub, `document.querySelector("[role=tablist]").dataset.fade === "both"`);
    await shot(pub, "22-sekme-ortada-390");
    await until(
      pub,
      `document.querySelector("[role=tab]").getAttribute("aria-selected") === "true"`,
    );
    // dokunmatik + koyu tema: ipucu ayni, yatay tasma yok
    await pub.setViewport({ width: 390, height: 844, touch: true });
    await pub.setColorScheme("dark");
    await pub.goto(`${BASE}/trendler`);
    await until(pub, "document.querySelector('[role=tablist]')");
    await until(pub, `document.querySelector("[role=tablist]").dataset.fade === "end"`);
    expect(
      await pub.evaluate<boolean>(`document.documentElement.scrollWidth <= window.innerWidth + 1`),
    ).toBe(true);
    await shot(pub, "23-sekme-ipucu-dokunmatik-koyu");
    await pub.setViewport({ width: 390, height: 844 });
    await pub.setColorScheme("light");
    // eski adres çapası: güzellik sekmesine yönlenir
    await pub.goto(`${BASE}/trendler?eski=1#trend-guzellik`);
    await until(pub, "document.querySelector('[role=tablist]')");
    await pubHydrated();
    await until(
      pub,
      `document.querySelector("[role=tab][aria-selected=true]").textContent.includes("Güzellik")`,
    );
  }, 180_000);
});
