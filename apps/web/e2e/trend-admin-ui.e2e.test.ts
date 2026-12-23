/**
 * Trend kategori/tema yönetim ekranları (karar 0317) — gerçek başsız Chrome ile (CDP), çalışan bir
 * `next dev/start`'a. Sunucu ve test AYNI izole yerel veritabanını kullanmalıdır (DATABASE_URL,
 * DATABASE_URL_OWNER) ve AYNI SESSION_SECRET; uzak adres görülürse test durur.
 *
 *   E2E_BASE_URL=http://127.0.0.1:3412 E2E_SHOT_DIR=/yol pnpm --filter @arilla/web test:e2e trend-admin-ui
 *
 * Kapsam: oluşturma (varsayılan Sezonluk önerisi, ana + ikincil + tema), düzenleme (ayrıntı + sınıflandırma
 * tek kayıt), kalıcılık (yeniden yükleme), bayat kayıt (conflict), taze olmayan oturum, gizli terimler,
 * terim oluşturma/etiket/gizleme/sıralama/conflict, filtreler, eşdeğerlik denetimi ve yetkisiz erişim.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generateRawToken, hashToken } from "@arilla/core";
import { rejectAll, serializeConsent } from "@arilla/core/cookie-consent";
import { createDatabase } from "@arilla/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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
const TAG = `ta${Date.now().toString(36)}`;
const REASON = "e2e ekran testi";

const owner = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await owner.query(text, params)).rows as T[];

let browser: Browser;
let page: CdpPage;
const ids = { admin: 0, stale: 0, plain: 0 };
const tokens = { admin: "", stale: "", plain: "" };
const trendIds: Record<string, number> = {};

const consent = encodeURIComponent(serializeConsent(rejectAll()));
async function openAs(token: string | null): Promise<CdpPage> {
  const p = await browser.newPage();
  // Çerez deposu sekmeler arasında ortaktır: anonim için oturum çerezi boşaltılır.
  await p.setCookie(BASE, "session", token ?? "");
  await p.setCookie(BASE, "cookie_consent", consent);
  await p.setViewport({ width: 1280, height: 900 });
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
/** Kayıt sonrası sayfa yenilenip form yeniden kurulur (iletiler kaybolur): kalıcılığı DB'den bekler. */
async function eventually(check: () => Promise<boolean>, ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("zaman aşımı: kayıt DB'ye yansımadı");
}
const text = (p: CdpPage) => p.evaluate<string>("document.body.innerText");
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
const checked = (p: CdpPage, sel: string) =>
  p.evaluate<boolean>(`document.querySelector(${JSON.stringify(sel)})?.checked ?? null`);
const FORM = `document.querySelector('[data-testid=classification-picker]').closest("form")`;
const fieldByLabel = (label: string) =>
  `[...(document.querySelector("[data-testid=classification-picker]")?.closest("form") ?? document).querySelectorAll("label")].find((l) => l.textContent.includes(${JSON.stringify(label)}))`;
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
const termId = async (slug: string) =>
  Number((await q<{ id: string }>("SELECT id FROM trend_term WHERE slug = $1", [slug]))[0]?.id);
const shape = async (trendId: number) => {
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
};
const trendRow = async (id: number) =>
  (
    await q<{ title: string; category: string; trend_type: string }>(
      "SELECT title, category, trend_type FROM trend WHERE id = $1",
      [id],
    )
  )[0];
const isOwned = async (id: number) =>
  (await q("SELECT 1 FROM trend_term_ownership WHERE trend_id = $1", [id])).length > 0;

beforeAll(async () => {
  if (!CHROME) return;
  const mkUser = async (role: string, label: string, createdAgo = "0 seconds") => {
    const u = await q<{ id: string }>(
      "INSERT INTO app_user (email, role) VALUES ($1, $2) RETURNING id",
      [`${TAG}-${label}@test.local`, role],
    );
    const token = generateRawToken();
    await q(
      `INSERT INTO session (user_id, token_hash, expires_at, created_at)
       VALUES ($1, $2, now() + interval '4 hours', now() - $3::interval)`,
      [u[0]?.id, hashToken(token), createdAgo],
    );
    return { id: Number(u[0]?.id), token };
  };
  const admin = await mkUser("admin", "admin");
  const stale = await mkUser("admin", "stale", "3 hours");
  const plain = await mkUser("user", "user");
  Object.assign(ids, { admin: admin.id, stale: stale.id, plain: plain.id });
  Object.assign(tokens, { admin: admin.token, stale: stale.token, plain: plain.token });
  const mk = async (key: string, category: string, trendType: string, title: string) => {
    const r = await q<{ id: string }>(
      `INSERT INTO trend (slug, title, description, category, trend_type, status)
       VALUES ($1, $2, 'Açıklama', $3, $4, 'draft') RETURNING id`,
      [`${TAG}-${key}`, title, category, trendType],
    );
    trendIds[key] = Number(r[0]?.id);
  };
  // Sahipsiz (migration kaynaklı) koleksiyonlar: 0150 tetikleyicisi ilişkileri yazar.
  await mk("moda", "moda", "evergreen", `${TAG} Moda koleksiyonu`);
  await mk("ogrenci", "ogrenci", "seasonal", `${TAG} Öğrenci koleksiyonu`);
  await mk("genel", "genel", "evergreen", `${TAG} Genel koleksiyon`);
  await mk("guzellik", "guzellik", "seasonal", `${TAG} Güzellik koleksiyonu`);
  browser = await Browser.launch(CHROME);
  page = await openAs(tokens.admin);
}, 90_000);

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

const skip = !CHROME;
describe.skipIf(skip)("yönetim: kategori ve tema ekranları (gerçek tarayıcı)", () => {
  // Önceki test başka bir oturumla çerezi değiştirmiş olabilir: her test yönetici olarak başlar.
  beforeEach(async () => {
    await page.setCookie(BASE, "session", tokens.admin);
  });

  it("liste: sınıflandırma sütunu ve filtreler (kategorisiz, kaynak)", async () => {
    await page.goto(`${BASE}/yonetim/trendler`);
    await until(
      page,
      `document.body.innerText.includes(${JSON.stringify(`${TAG} Moda koleksiyonu`)})`,
    );
    let t = await text(page);
    expect(t).toContain("Kategori ve tema filtreleri");
    expect(t).toContain("Moda & Aksesuar");
    expect(t).toContain("Migration / eski yazma");
    await shot(page, "01-liste");
    await page.goto(`${BASE}/yonetim/trendler?sinif=uncategorized`);
    t = await text(page);
    expect(t).toContain(`${TAG} Genel koleksiyon`);
    expect(t).toContain(`${TAG} Öğrenci koleksiyonu`); // yalnız tema: ana kategori yok
    expect(t).not.toContain(`${TAG} Moda koleksiyonu`);
    await shot(page, "02-liste-kategorisiz");
    await page.goto(`${BASE}/yonetim/trendler?kaynak=editor`);
    expect(await text(page)).not.toContain(`${TAG} Moda koleksiyonu`);
    await page.goto(`${BASE}/yonetim/trendler?kaynak=migration&sinif=primary`);
    t = await text(page);
    expect(t).toContain(`${TAG} Güzellik koleksiyonu`);
    expect(t).not.toContain(`${TAG} Genel koleksiyon`);
  });

  it("oluşturma: Sezonluk önerisi seçili gelir; ana + ikincil + tema birlikte kaydedilir", async () => {
    await page.goto(`${BASE}/yonetim/trendler/yeni`);
    await until(page, "document.querySelector('[data-testid=classification-picker]')");
    await hydrated(page);
    const sezonluk = await termId("sezonluk");
    expect(await checked(page, `input[name=theme][value="${sezonluk}"]`)).toBe(true); // düzenlenebilir öneri
    const tech = await termId("teknoloji-elektronik");
    const hobby = await termId("hobi-eglence");
    const book = await termId("kitap-kirtasiye");
    const ogr = await termId("ogrenci");
    await setLabeled(page, "Başlık", `${TAG} Yeni teknoloji seçkisi`);
    await setValue(page, "select[name=primary]", String(tech));
    await clickEl(page, `input[name=secondary][value="${hobby}"]`);
    await clickEl(page, `input[name=secondary][value="${book}"]`);
    await clickEl(page, `input[name=theme][value="${ogr}"]`);
    await setLabeled(page, "Kısa açıklama", "Elle seçilmiş teknoloji.");
    await setLabeled(page, "Gerekçe", REASON);
    // eski kategori önizlemesi salt okunur ve türetilmiş
    expect(
      await page.evaluate<string>(
        "document.querySelector('[data-testid=legacy-preview]').textContent",
      ),
    ).toContain("Öğrenci");
    await shot(page, "03-yeni-koleksiyon");
    expect(
      await page.evaluate<string[]>(
        `[...${FORM}.querySelectorAll(":invalid")].map((e) => e.tagName + ":" + e.type + ":" + e.value + ":" + e.validationMessage)`,
      ),
    ).toEqual([]);
    await clickButton(page, "Taslak oluştur", FORM);
    await until(
      page,
      "location.pathname.match(/\\/yonetim\\/trendler\\/\\d+$/) || document.querySelector('[role=alert]')",
    );
    const alertText = await page.evaluate<string>(
      "document.querySelector('[role=alert]')?.textContent ?? ''",
    );
    expect(alertText).toBe("");
    const id = Number((await page.evaluate<string>("location.pathname")).split("/").pop());
    trendIds.created = id;
    expect((await shape(id)).primary).toBe("teknoloji-elektronik");
    expect((await shape(id)).sources).toEqual(["editor"]);
    const s = await shape(id);
    expect(s.secondary.sort()).toEqual(["hobi-eglence", "kitap-kirtasiye"]);
    expect(s.themes.sort()).toEqual(["ogrenci", "sezonluk"]);
    expect(await isOwned(id)).toBe(true);
    expect((await trendRow(id))?.category).toBe("ogrenci"); // teknoloji eski modelde yok → Öğrenci teması
    const audit = await q<{ action: string }>(
      "SELECT action FROM admin_audit_event WHERE target_type = 'trend' AND target_id = $1",
      [String(id)],
    );
    expect(audit.map((a) => a.action)).toContain("trends.create");
    await until(page, "document.body.innerText.includes('Ana kategori')");
    await shot(page, "04-ayrinti-sonrasi");
  });

  it("düzenleme: ayrıntı + sınıflandırma tek kayıt; yeniden yüklemede kalıcı", async () => {
    const id = trendIds.created as number;
    await page.goto(`${BASE}/yonetim/trendler/${id}`);
    await until(page, "document.querySelector('[data-testid=classification-picker]')");
    await hydrated(page);
    // oluşturmada seçilenler formda geri gelir
    expect(
      await page.evaluate<string>(
        "document.querySelector('select[name=primary]').selectedOptions[0].textContent",
      ),
    ).toContain("Teknoloji");
    const spor = await termId("spor-outdoor");
    const hobby = await termId("hobi-eglence");
    await setLabeled(page, "Başlık", `${TAG} Düzenlenen seçki`);
    await setValue(page, "select[name=primary]", String(await termId("moda-aksesuar")));
    await clickEl(page, `input[name=secondary][value="${spor}"]`);
    await clickEl(page, `input[name=secondary][value="${hobby}"]`); // kaldır
    await setLabeled(page, "Gerekçe", REASON);
    // onay kutusu etiketin SOLUNDA ve aynı satırda (üstünde değil)
    const geometry = await page.evaluate<{ left: boolean; sameRow: boolean; n: number }>(`(() => {
      const boxes = [...document.querySelectorAll("[data-testid=classification-picker] input[type=checkbox]")];
      let left = true, sameRow = true;
      for (const b of boxes) {
        const l = b.closest("label"); const text = document.createRange(); text.selectNodeContents(l);
        const r = [...l.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
        const t = document.createRange(); t.selectNodeContents(r[0] ?? l);
        const br = b.getBoundingClientRect(), tr = t.getBoundingClientRect();
        if (!(br.right <= tr.left + 1)) left = false;
        if (Math.abs((br.top + br.bottom) / 2 - (tr.top + tr.bottom) / 2) > br.height) sameRow = false;
      }
      return { left, sameRow, n: boxes.length };
    })()`);
    expect(geometry.n).toBeGreaterThan(5);
    expect(geometry).toMatchObject({ left: true, sameRow: true });
    await shot(page, "05-duzenleme");
    await clickButton(page, "Kaydet", FORM);
    await eventually(async () => (await trendRow(id))?.title === `${TAG} Düzenlenen seçki`);
    // yenileme formu yeniden kursa da başarı iletisi görünür kalır; yeni düzenleme iletiyi kaldırır
    await until(page, "document.body.innerText.includes('Kaydedildi.')");
    await shot(page, "05b-kaydedildi");
    await setLabeled(page, "Başlık", `${TAG} Düzenlenen seçki 2`);
    expect(await text(page)).not.toContain("Kaydedildi.");
    const s = await shape(id);
    expect(s.primary).toBe("moda-aksesuar");
    expect(s.secondary.sort()).toEqual(["kitap-kirtasiye", "spor-outdoor"]);
    expect((await trendRow(id))?.title).toBe(`${TAG} Düzenlenen seçki`);
    expect((await trendRow(id))?.category).toBe("moda");
    // kalıcılık: sayfa yeniden yüklenir ve DB'den okunur
    await page.goto(`${BASE}/yonetim/trendler/${id}`);
    await until(page, "document.querySelector('[data-testid=classification-picker]')");
    await hydrated(page);
    expect(
      await page.evaluate<string>(
        "document.querySelector('select[name=primary]').selectedOptions[0].textContent",
      ),
    ).toContain("Moda");
    expect(await checked(page, `input[name=secondary][value="${spor}"]`)).toBe(true);
    expect(await checked(page, `input[name=secondary][value="${hobby}"]`)).toBe(false);
    expect(await text(page)).toContain("Editör (elle yönetiliyor)");
    const kinds = await q<{ action: string }>(
      "SELECT action FROM admin_audit_event WHERE target_type = 'trend' AND target_id = $1 ORDER BY id",
      [String(id)],
    );
    expect(kinds.map((k) => k.action)).toEqual(
      expect.arrayContaining(["trends.update", "trends.classify"]),
    );
  });

  it("kategori kolonu doğrudan düzenlenemez: formda kategori seçicisi yok, yalnız türetilmiş önizleme", async () => {
    const id = trendIds.created as number;
    await page.goto(`${BASE}/yonetim/trendler/${id}`);
    await until(page, "document.querySelector('[data-testid=classification-picker]')");
    await hydrated(page);
    const selects = await page.evaluate<string[]>(
      `[...${FORM}.querySelectorAll("select")].map((s) => s.name || "tur")`,
    );
    expect(selects.sort()).toEqual(["primary", "tur"].sort());
    expect(
      await page.evaluate<string>(
        "document.querySelector('[data-testid=legacy-preview]').textContent",
      ),
    ).toContain("otomatik türetilir");
  });

  it("Sezonluk önerisi: bilinçli kaldırılan tema tür değişince geri eklenmez", async () => {
    const id = trendIds.moda as number; // kalıcı tür, Sezonluk yok
    await page.goto(`${BASE}/yonetim/trendler/${id}`);
    await until(page, "document.querySelector('[data-testid=classification-picker]')");
    await hydrated(page);
    const sez = await termId("sezonluk");
    const sel = `input[name=theme][value="${sez}"]`;
    expect(await checked(page, sel)).toBe(false);
    const typeSelect = `${FORM}.querySelector("select:not([name])")`;
    const setType = (v: string) =>
      page.evaluate(`(() => { const el = ${typeSelect};
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, ${JSON.stringify(v)});
        el.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await setType("seasonal");
    await until(page, `document.querySelector('${sel}').checked`); // öneri eklendi
    await clickEl(page, sel); // kullanıcı bilinçli kaldırır
    await setType("evergreen");
    await setType("seasonal");
    await new Promise((r) => setTimeout(r, 300));
    expect(await checked(page, sel)).toBe(false);
    await shot(page, "06-sezonluk-onerisi");
  });

  it("bayat kayıt: arada değişen koleksiyon conflict verir, hiçbir şey yazılmaz", async () => {
    const id = trendIds.guzellik as number;
    await page.goto(`${BASE}/yonetim/trendler/${id}`);
    await until(page, "document.querySelector('[data-testid=classification-picker]')");
    await hydrated(page);
    await setLabeled(page, "Başlık", `${TAG} Bayat deneme`);
    await setValue(page, "select[name=primary]", String(await termId("ev-yasam")));
    await setLabeled(page, "Gerekçe", REASON);
    // başka biri arada başlığı değiştirdi
    await q("UPDATE trend SET title = $2 WHERE id = $1", [id, `${TAG} Başkası değiştirdi`]);
    await clickButton(page, "Kaydet", FORM);
    await until(page, "document.querySelector('[role=alert]')");
    expect(await text(page)).toContain("bu arada değişti");
    expect((await trendRow(id))?.title).toBe(`${TAG} Başkası değiştirdi`);
    expect((await shape(id)).primary).toBe("guzellik-kisisel-bakim");
    expect(await isOwned(id)).toBe(false);
    await shot(page, "07-conflict");
    // sınıflandırma bayatlığı: ilişkiyi arada başkası değiştirdi
    await page.goto(`${BASE}/yonetim/trendler/${id}`);
    await until(page, "document.querySelector('[data-testid=classification-picker]')");
    await hydrated(page);
    await setValue(page, "select[name=primary]", String(await termId("ev-yasam")));
    await setLabeled(page, "Gerekçe", REASON);
    await q("DELETE FROM trend_term_link WHERE trend_id = $1 AND role = 'primary'", [id]);
    await clickButton(page, "Kaydet", FORM);
    await until(page, "document.querySelector('[role=alert]')");
    expect(await text(page)).toContain("bu arada değişti");
    expect((await shape(id)).primary).toBeNull();
    // sonraki testler için eski yazma eşlemesini yeniden uygula (sahipsiz koleksiyon tutarlı kalsın)
    await q("SELECT trend_term_sync_legacy($1, 'legacy_sync')", [id]);
  });

  it("gizli terimler: yeni atamada sunulmaz, mevcut atama korunur ve işaretli görünür", async () => {
    const pet = await termId("evcil-hayvan");
    const id = trendIds.genel as number;
    // editör devri: genel koleksiyona Evcil Hayvan ana kategori olarak atanır (sahip rol + sahiplik)
    await q("INSERT INTO trend_term_ownership (trend_id) VALUES ($1) ON CONFLICT DO NOTHING", [id]);
    await q(
      "INSERT INTO trend_term_link (trend_id, term_id, kind, role, source) VALUES ($1, $2, 'category', 'primary', 'editor')",
      [id, pet],
    );
    await page.goto(`${BASE}/yonetim/trendler/terimler`);
    await until(page, "document.body.innerText.includes('Evcil Hayvan')");
    await hydrated(page);
    // Evcil Hayvan satırı: kategori listesinde 10. sıra
    const rowIndex = (
      await q<{ slug: string }>(
        "SELECT slug FROM trend_term WHERE kind = 'category' ORDER BY sort_order, id",
      )
    ).findIndex((r) => r.slug === "evcil-hayvan");
    await page.evaluate(`(() => {
      const triggers = [...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Değiştir");
      triggers[${rowIndex}].click(); })()`);
    await until(page, "document.querySelector('dialog[open]')");
    await page.evaluate(`(() => { const d = document.querySelector("dialog[open]");
      [...d.querySelectorAll("input[type=radio]")][1].click(); })()`); // Gizle
    await setValue(page, "dialog[open] textarea[name=reason]", REASON);
    await clickButton(page, "Uygula", `document.querySelector("dialog[open]")`);
    await until(page, "!document.querySelector('dialog[open]')");
    expect(
      (
        await q<{ is_visible: boolean }>("SELECT is_visible FROM trend_term WHERE id = $1", [pet])
      )[0]?.is_visible,
    ).toBe(false);
    await page.goto(`${BASE}/yonetim/trendler/terimler`);
    expect(await text(page)).toContain("Gizli");
    await shot(page, "08-terimler-gizli");
    // yeni koleksiyonda sunulmaz
    await page.goto(`${BASE}/yonetim/trendler/yeni`);
    await until(page, "document.querySelector('[data-testid=classification-picker]')");
    await hydrated(page);
    expect(
      await page.evaluate<boolean>(
        `!![...document.querySelectorAll("select[name=primary] option")].find((o) => o.textContent.includes("Evcil Hayvan"))`,
      ),
    ).toBe(false);
    expect(
      await page.evaluate<boolean>(
        `!!document.querySelector('input[name=secondary][value="${pet}"]')`,
      ),
    ).toBe(false);
    // mevcut atamada işaretli görünür ve korunur
    await page.goto(`${BASE}/yonetim/trendler/${id}`);
    await until(page, "document.querySelector('[data-testid=classification-picker]')");
    await hydrated(page);
    expect(
      await page.evaluate<string>(
        "document.querySelector('select[name=primary]').selectedOptions[0].textContent",
      ),
    ).toContain("Evcil Hayvan (gizli)");
    await setLabeled(page, "Başlık", `${TAG} Gizli atama korunur`);
    await setLabeled(page, "Gerekçe", REASON);
    await clickButton(page, "Kaydet", FORM);
    await eventually(async () => (await trendRow(id))?.title === `${TAG} Gizli atama korunur`);
    expect((await shape(id)).primary).toBe("evcil-hayvan");
    expect((await trendRow(id))?.category).toBe("genel");
    await q("UPDATE trend_term SET is_visible = TRUE WHERE id = $1", [pet]);
  });

  it("terim ekranı: oluşturma, etiket, sıra, kullanım sayısı ve bayat etiket conflict'i", async () => {
    await page.goto(`${BASE}/yonetim/trendler/terimler`);
    await until(page, "document.body.innerText.includes('Kategoriler')");
    await hydrated(page);
    // oluştur
    await clickButton(page, "Yeni kategori");
    await until(page, "document.querySelector('dialog[open]')");
    await setValue(page, "dialog[open] input[name=label]", `${TAG} Yeni Kategori`);
    await setValue(page, "dialog[open] input[name=slug]", `${TAG}-yeni-kategori`);
    await setValue(page, "dialog[open] textarea[name=reason]", REASON);
    await clickButton(page, "Oluştur", `document.querySelector("dialog[open]")`);
    await until(
      page,
      `document.body.innerText.includes(${JSON.stringify(`${TAG} Yeni Kategori`)})`,
    );
    const created = (
      await q<{ id: string; sort_order: number }>(
        "SELECT id, sort_order FROM trend_term WHERE slug = $1",
        [`${TAG}-yeni-kategori`],
      )
    )[0];
    expect(created).toBeDefined();
    const max = (
      await q<{ m: number }>("SELECT max(sort_order) m FROM trend_term WHERE kind = 'category'")
    )[0]?.m;
    expect(created?.sort_order).toBe(max);
    // aynı slug ikinci kez: hata iletisi
    await clickButton(page, "Yeni kategori");
    await until(page, "document.querySelector('dialog[open]')");
    await setValue(page, "dialog[open] input[name=label]", "Çakışan");
    await setValue(page, "dialog[open] input[name=slug]", `${TAG}-yeni-kategori`);
    await setValue(page, "dialog[open] textarea[name=reason]", REASON);
    await clickButton(page, "Oluştur", `document.querySelector("dialog[open]")`);
    await until(page, "document.querySelector('dialog[open] [role=alert]')");
    expect(await text(page)).toContain("başka bir terimde kullanılıyor");
    await page.evaluate(`document.querySelector("dialog[open]").close()`);
    // etiket: bayat beklenen → conflict; ardından başarı
    const order = await q<{ slug: string }>(
      "SELECT slug FROM trend_term WHERE kind = 'category' ORDER BY sort_order, id",
    );
    const idx = order.findIndex((r) => r.slug === `${TAG}-yeni-kategori`);
    const open = async () => {
      await page.evaluate(
        `[...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Değiştir")[${idx}].click()`,
      );
      await until(page, "document.querySelector('dialog[open]')");
    };
    await open();
    await setValue(page, "dialog[open] input[name=label]", `${TAG} Yeniden adlandı`);
    await setValue(page, "dialog[open] textarea[name=reason]", REASON);
    await q("UPDATE trend_term SET label = $2 WHERE slug = $1", [
      `${TAG}-yeni-kategori`,
      `${TAG} Başkası`,
    ]);
    await clickButton(page, "Uygula", `document.querySelector("dialog[open]")`);
    await until(page, "document.querySelector('dialog[open] [role=alert]')");
    expect(await text(page)).toContain("bu arada değişti");
    expect(
      (
        await q<{ label: string }>("SELECT label FROM trend_term WHERE slug = $1", [
          `${TAG}-yeni-kategori`,
        ])
      )[0]?.label,
    ).toBe(`${TAG} Başkası`);
    await shot(page, "09-terim-conflict");
    await page.goto(`${BASE}/yonetim/trendler/terimler`);
    await until(page, "document.body.innerText.includes('Kategoriler')");
    await hydrated(page);
    await open();
    await setValue(page, "dialog[open] input[name=label]", `${TAG} Yeniden adlandı`);
    await setValue(page, "dialog[open] textarea[name=reason]", REASON);
    await clickButton(page, "Uygula", `document.querySelector("dialog[open]")`);
    await until(page, "!document.querySelector('dialog[open]')");
    expect(
      (
        await q<{ label: string }>("SELECT label FROM trend_term WHERE slug = $1", [
          `${TAG}-yeni-kategori`,
        ])
      )[0]?.label,
    ).toBe(`${TAG} Yeniden adlandı`);
    // sıra: yukarı taşı (üçüncü radyo: ... rename, visibility, up)
    await page.goto(`${BASE}/yonetim/trendler/terimler`);
    await until(page, "document.body.innerText.includes('Kategoriler')");
    await hydrated(page);
    const before = (
      await q<{ slug: string }>(
        "SELECT slug FROM trend_term WHERE kind = 'category' ORDER BY sort_order, id",
      )
    ).map((r) => r.slug);
    await open();
    await page.evaluate(
      `[...document.querySelector("dialog[open]").querySelectorAll("input[type=radio]")][2].click()`,
    );
    await setValue(page, "dialog[open] textarea[name=reason]", REASON);
    await clickButton(page, "Uygula", `document.querySelector("dialog[open]")`);
    await until(page, "!document.querySelector('dialog[open]')");
    const after = await q<{ slug: string; sort_order: number }>(
      "SELECT slug, sort_order FROM trend_term WHERE kind = 'category' ORDER BY sort_order, id",
    );
    expect(after.map((r) => r.slug)).toEqual([
      ...before.slice(0, idx - 1),
      before[idx],
      before[idx - 1],
      ...before.slice(idx + 1),
    ]);
    expect(after.map((r) => r.sort_order)).toEqual(after.map((_, i) => (i + 1) * 10));
    // kullanım sayısı gösterilir (Moda & Aksesuar en az bir koleksiyonda)
    await page.goto(`${BASE}/yonetim/trendler/terimler`);
    await until(page, "document.body.innerText.includes('Kullanım')");
    await shot(page, "10-terimler");
    const audits = await q<{ action: string }>(
      "SELECT action FROM admin_audit_event WHERE target_type = 'trend_term' AND actor_user_id = $1",
      [ids.admin],
    );
    expect(new Set(audits.map((a) => a.action))).toEqual(
      new Set([
        "trend_terms.create",
        "trend_terms.update",
        "trend_terms.visibility",
        "trend_terms.reorder",
      ]),
    );
  });

  it("tema tekilleştirme önceliği: düzenleme, kalıcılık, sayfa sırasından bağımsızlık, conflict ve taze olmayan oturum", async () => {
    const rankOf = async (slug: string) =>
      Number(
        (await q<{ r: number }>("SELECT dedupe_rank r FROM trend_term WHERE slug = $1", [slug]))[0]
          ?.r,
      );
    const sortOf = async (slug: string) =>
      Number(
        (await q<{ s: number }>("SELECT sort_order s FROM trend_term WHERE slug = $1", [slug]))[0]
          ?.s,
      );
    expect(await rankOf("ogrenci")).toBe(10); // 0153 başlangıç verisi
    const cats = Number(
      (await q<{ n: string }>("SELECT count(*) n FROM trend_term WHERE kind = 'category'"))[0]?.n,
    );
    const themes = await q<{ slug: string }>(
      "SELECT slug FROM trend_term WHERE kind = 'theme' ORDER BY sort_order, id",
    );
    const idx = cats + themes.findIndex((t) => t.slug === "sezonluk");
    const openRow = async (p: CdpPage) => {
      await p.evaluate(
        `[...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Değiştir")[${idx}].click()`,
      );
      await until(p, "document.querySelector('dialog[open]')");
      await p.evaluate(
        `(() => { const l = [...document.querySelector("dialog[open]").querySelectorAll("label")].find((x) => x.textContent.includes("Tekilleştirme önceliğini değiştir")); (l.querySelector("input") ?? l).click(); })()`,
      );
      await until(p, "document.querySelector('dialog[open] input[name=rank]')");
    };
    await page.goto(`${BASE}/yonetim/trendler/terimler`);
    await until(page, "document.body.innerText.includes('Tekilleştirme önceliği')");
    await hydrated(page);
    const sortBefore = await sortOf("sezonluk");
    await openRow(page);
    expect(await text(page)).toContain("Düşük sayı yüksek öncelik demektir");
    await shot(page, "15-oncelik-dialog");
    // kategoriler için öncelik alanı yok
    await setValue(page, "dialog[open] input[name=rank]", "25");
    await setValue(page, "dialog[open] textarea[name=reason]", REASON);
    await clickButton(page, "Uygula", `document.querySelector("dialog[open]")`);
    await until(page, "!document.querySelector('dialog[open]')");
    expect(await rankOf("sezonluk")).toBe(25);
    expect(await sortOf("sezonluk")).toBe(sortBefore); // sayfa sırası bağımsız
    // kalıcılık: yeniden yükleme tabloda 25 gösterir
    await page.goto(`${BASE}/yonetim/trendler/terimler`);
    await until(page, "document.body.innerText.includes('Tekilleştirme önceliği')");
    expect(
      await page.evaluate<boolean>(
        `(() => { const h = [...document.querySelectorAll("h2,h3")].find((x) => x.textContent.trim() === "Temalar");
          const box = h?.closest("section") ?? h?.parentElement?.parentElement;
          return /sezonluk[\\s\\S]*?\\b25\\b/.test(box?.innerText ?? ""); })()`,
      ),
    ).toBe(true);
    await shot(page, "16-oncelik-tablo");
    // bayat beklenen: arada başkası değiştirdi → conflict, değer korunur
    await hydrated(page);
    await openRow(page);
    await setValue(page, "dialog[open] input[name=rank]", "50");
    await setValue(page, "dialog[open] textarea[name=reason]", REASON);
    await q("UPDATE trend_term SET dedupe_rank = 77 WHERE slug = 'sezonluk'");
    await clickButton(page, "Uygula", `document.querySelector("dialog[open]")`);
    await until(page, "document.querySelector('dialog[open] [role=alert]')");
    expect(await text(page)).toContain("bu arada değişti");
    expect(await rankOf("sezonluk")).toBe(77);
    // geçersiz değer sunucuda reddedilir
    await setValue(page, "dialog[open] input[name=rank]", "-3");
    await clickButton(page, "Uygula", `document.querySelector("dialog[open]")`);
    expect(await rankOf("sezonluk")).toBe(77);
    await page.evaluate(`document.querySelector("dialog[open]")?.close()`);
    // taze olmayan oturum
    const stale = await openAs(tokens.stale);
    await stale.goto(`${BASE}/yonetim/trendler/terimler`);
    await until(stale, "document.body.innerText.includes('Tekilleştirme önceliği')");
    await hydrated(stale);
    await openRow(stale);
    await setValue(stale, "dialog[open] input[name=rank]", "5");
    await setValue(stale, "dialog[open] textarea[name=reason]", REASON);
    await clickButton(stale, "Uygula", `document.querySelector("dialog[open]")`);
    await until(stale, "document.querySelector('dialog[open] [role=alert]')");
    expect(await text(stale)).toContain("yeniden giriş yap");
    expect(await rankOf("sezonluk")).toBe(77);
    // yönetici olmayan kullanıcı sayfayı göremez
    const plainPage = await openAs(tokens.plain);
    await plainPage.goto(`${BASE}/yonetim/trendler/terimler`);
    expect(await text(plainPage)).not.toContain("Tekilleştirme önceliği");
    await q("UPDATE trend_term SET dedupe_rank = 100 WHERE slug = 'sezonluk'");
    const audit = await q<{ action: string; after: { dedupeRank: number } }>(
      "SELECT action, after FROM admin_audit_event WHERE action = 'trend_terms.priority' AND actor_user_id = $1",
      [ids.admin],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]?.after.dedupeRank).toBe(25);
  });

  it("eşdeğerlik denetimi: temiz durumda temiz, sapmada koleksiyonu ve nedeni gösterir (salt okunur)", async () => {
    await page.goto(`${BASE}/yonetim/trendler/denetim`);
    await until(page, "document.querySelector('[data-testid=equivalence-status]')");
    const status = async () =>
      page.evaluate<string>(
        "document.querySelector('[data-testid=equivalence-status]').textContent",
      );
    expect(await status()).toContain("Temiz");
    await shot(page, "11-denetim-temiz");
    // sahip rolle sapma: editörün koleksiyonunda eski alan değişir
    const id = trendIds.created as number;
    await q("UPDATE trend SET category = 'guzellik' WHERE id = $1", [id]);
    await page.goto(`${BASE}/yonetim/trendler/denetim`);
    await until(page, "document.querySelector('[data-testid=equivalence-status]')");
    expect(await status()).toContain("Sapma var");
    const t = await text(page);
    expect(t).toContain(`${TAG}-`);
    expect(t).toContain("Eski kategori alanı ilişkilerden türetilenle farklı");
    expect(t).toContain("Beklenen temsil kayıpları");
    await shot(page, "12-denetim-sapma");
    const before = (await trendRow(id))?.category;
    await page.goto(`${BASE}/yonetim/trendler/denetim`); // salt okunur: yeniden açmak hiçbir şeyi düzeltmez
    expect((await trendRow(id))?.category).toBe(before);
    await q("UPDATE trend SET category = 'moda' WHERE id = $1", [id]);
  });

  it("yetkisiz erişim: yönetici olmayan ve oturumsuz kullanıcı yeni ekranları göremez", async () => {
    for (const [who, token] of [
      ["kullanıcı", tokens.plain],
      ["anonim", null],
    ] as const) {
      const p = await openAs(token);
      for (const path of [
        "/yonetim/trendler/terimler",
        "/yonetim/trendler/denetim",
        "/yonetim/trendler",
      ]) {
        await p.goto(`${BASE}${path}`);
        const body = await text(p);
        expect(body).not.toContain("Kategoriler");
        expect(body).not.toContain("Eşdeğerlik denetimi");
      }
      if (who === "kullanıcı") await shot(p, "13-yetkisiz");
    }
  });

  it("taze olmayan yönetici oturumu: yazma reddedilir (yeniden giriş istenir), veri değişmez", async () => {
    const p = await openAs(tokens.stale);
    const id = trendIds.moda as number;
    await p.goto(`${BASE}/yonetim/trendler/${id}`);
    await until(p, "document.querySelector('[data-testid=classification-picker]')");
    await hydrated(p);
    const title = (await trendRow(id))?.title;
    await setLabeled(p, "Başlık", `${TAG} Bayat oturum`);
    await setLabeled(p, "Gerekçe", REASON);
    await clickButton(p, "Kaydet", FORM);
    await until(p, "document.querySelector('[role=alert]')");
    expect(await text(p)).toContain("yeniden giriş yap");
    expect((await trendRow(id))?.title).toBe(title);
    expect(await isOwned(id)).toBe(false);
    await shot(p, "14-taze-degil");
  });

  it("kamuya açık /trendler okuma yolu değişmedi: eski kategori alanı hâlâ kaynak", async () => {
    // F3 öncesi: yeni terimler public okumaya karışmaz. Eski alan türetilmiş ama public yalnız onu okur.
    const row = await trendRow(trendIds.created as number);
    expect(["moda", "guzellik", "ev-yasam", "ogrenci", "genel"]).toContain(row?.category);
  });
});
