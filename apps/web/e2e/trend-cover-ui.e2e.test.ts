/**
 * Editoryal kapak yönetimi (karar 0318) — gerçek başsız Chrome (CDP) + izole yerel DB + SAHTE nesne deposu.
 * Sunucu: `next dev` (üretim değil), `TREND_COVER_UPLOAD=on`, `TREND_COVER_FAKE_STORAGE_DIR=$E2E_FAKE_DIR`,
 * Temiz çalışma klasörü gerekir: önce `apps/web/.next` silinir. Üretim derlemesinin (`next build`) çıktısı
 * dururken `next dev` açılırsa yükleme paneli testleri zaman aşımına uğrar.
 * test ile AYNI DATABASE_URL/DATABASE_URL_OWNER ve SESSION_SECRET. Gerçek R2 anahtarı kullanılmaz;
 * `https://fake-media.test/*` istekleri tarayıcıda ağ katmanında sahte dizinden karşılanır.
 *
 *   E2E_BASE_URL=http://127.0.0.1:3413 E2E_FAKE_DIR=/yol E2E_SHOT_DIR=/yol2 \
 *     pnpm --filter @arilla/web test:e2e trend-cover-ui
 */
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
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
const FAKE_DIR = process.env.E2E_FAKE_DIR ?? "";
const SHOTS = process.env.E2E_SHOT_DIR;
const CHROME = findChrome();
const TAG = `tc${Date.now().toString(36)}`;
const REASON = "e2e kapak testi";

// sharp yalnız packages/core bağımlılığıdır; web paketine yeni bağımlılık eklenmez.
const sharp = createRequire(new URL("../../../packages/core/package.json", import.meta.url))(
  "sharp",
) as typeof import("../../../packages/core/node_modules/sharp").default;

const owner = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await owner.query(text, params)).rows as T[];

let browser: Browser;
let page: CdpPage;
let token = "";
const trendIds: Record<string, number> = {};
const consent = encodeURIComponent(serializeConsent(rejectAll()));
const WORK = join(FAKE_DIR || ".", "..", `${TAG}-files`);

async function shot(p: CdpPage, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await p.screenshot(true), "base64"));
}
async function until(p: CdpPage, expression: string, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await p.evaluate<boolean>(`Boolean(${expression})`).catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`zaman aşımı: ${expression.slice(0, 140)}`);
}
async function eventually(check: () => Promise<boolean>, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("zaman aşımı: durum DB'ye yansımadı");
}
const text = (p: CdpPage) => p.evaluate<string>("document.body.innerText");
const setValue = (p: CdpPage, selector: string, value: string) =>
  p.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) throw new Error("öğe yok: ${selector.replace(/"/g, "'")}");
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  })()`);
const clickButton = (p: CdpPage, label: string) =>
  p.evaluate(`(() => {
    const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === ${JSON.stringify(label)} && !x.disabled);
    if (!b) throw new Error("düğme yok/kapalı: ${label}"); b.click(); })()`);
const hydrated = (p: CdpPage) =>
  until(
    p,
    `(() => { const el = document.querySelector("[data-testid=cover-panel] input[type=file]");
      return el && Object.keys(el).some((k) => k.startsWith("__reactProps")); })()`,
  );
const trendRow = async (id: number) =>
  (
    await q<Record<string, unknown>>(
      `SELECT hero_image_url, hero_media_key, hero_focal_x, hero_focal_y, hero_source_kind,
              hero_source_note, hero_license_ref, hero_ai_provider, hero_ai_model FROM trend WHERE id = $1`,
      [id],
    )
  )[0] as Record<string, string | number | null>;

/** Sol yarı kırmızı, sağ yarı mavi; kırpmada odak etkisi gözle ve piksel olarak görünür. */
async function makeImage(name: string, w: number, h: number, format: "jpeg" | "png" = "jpeg") {
  mkdirSync(WORK, { recursive: true });
  const left = await sharp({
    create: { width: Math.floor(w / 2), height: h, channels: 3, background: "#c0392b" },
  })
    .png()
    .toBuffer();
  const buf = await sharp({ create: { width: w, height: h, channels: 3, background: "#2c5aa0" } })
    .composite([{ input: left, left: 0, top: 0 }])
    [format]()
    .toBuffer();
  const path = join(WORK, name);
  writeFileSync(path, buf);
  return path;
}

async function openEditor(key: string) {
  await page.goto(`${BASE}/yonetim/trendler/${trendIds[key]}`);
  await hydrated(page);
}
/** "Tüm koleksiyonlar" bölümü kapalı gelir: açılınca kartlar görünür. */
async function openAll(p: CdpPage) {
  await until(p, 'document.querySelector("#trend-all details")');
  await p.evaluate('document.querySelector("#trend-all details").open = true');
}
/** Kartın `article`'ı: bağlantı kapakla aynı kartta, ayrı öğedir. */
const cardOf = (slug: string) =>
  `[...document.querySelectorAll("article")].find((x) => x.querySelector("a")?.href.includes(${JSON.stringify(slug)}))`;
const pick = async (path: string) => {
  await page.setFileInput("[data-testid=cover-file]", path);
};
const fillLicensed = async () => {
  await setValue(page, "[data-testid=cover-kind]", "licensed");
  await until(page, 'document.querySelector("[data-testid=cover-license]")');
  await setValue(page, "[data-testid=cover-note]", "Örnek Ajans");
  await setValue(page, "[data-testid=cover-license]", "LIC-2026-001");
  await setValue(page, "[data-testid=cover-reason]", REASON);
};

const misses: string[] = [];
const fakeResolver = (url: string) => {
  const key = new URL(url).pathname.replace(/^\/+/, "");
  const file = join(FAKE_DIR, key);
  if (key.includes("..") || !existsSync(file)) {
    misses.push(key);
    return null;
  }
  return { body: readFileSync(file), type: "image/webp" };
};

beforeAll(async () => {
  if (!CHROME || !FAKE_DIR) return;
  mkdirSync(FAKE_DIR, { recursive: true });
  const u = await q<{ id: string }>(
    "INSERT INTO app_user (email, role) VALUES ($1,'admin') RETURNING id",
    [`${TAG}-admin@test.local`],
  );
  token = generateRawToken();
  await q(
    "INSERT INTO session (user_id, token_hash, expires_at, created_at) VALUES ($1,$2, now() + interval '4 hours', now())",
    [u[0]?.id, hashToken(token)],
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
  let order = 900;
  const mk = async (key: string, status: string, hero: string | null) => {
    const r = await q<{ id: string }>(
      `INSERT INTO trend (slug, title, description, category, trend_type, status, sort_order, hero_image_url)
       VALUES ($1,$2,'Açıklama','genel','evergreen',$3,$4,$5) RETURNING id`,
      [`${TAG}-${key}`, `${TAG} ${key}`, status, order++, hero],
    );
    const id = Number(r[0]?.id);
    trendIds[key] = id;
    for (const [i, p] of products.entries())
      await q("INSERT INTO trend_product (trend_id, product_id, sort_order) VALUES ($1,$2,$3)", [
        id,
        p,
        i,
      ]);
  };
  await mk("yeni", "published", null); // kapaksız → yükleme
  await mk("eski", "published", "https://legacy.test.example/eski.jpg"); // kayıtsız eski kapak
  await mk("dikey", "published", null); // 900x1400 dikey master
  await mk("kucuk", "published", null); // 1200x800 master
  await mk("duyarli", "published", null); // srcset/sizes ölçümü
  for (let i = 1; i <= 7; i++) await mk(`vitrin${i}`, "published", null);
  await mk("hata", "draft", null);
  await mk("catisma", "draft", null);
  browser = await Browser.launch(CHROME);
  page = await browser.newPage();
  await page.setCookie(BASE, "session", token);
  await page.setCookie(BASE, "cookie_consent", consent);
  await page.setViewport({ width: 1280, height: 1000 });
  await page.serveHost("fake-media.test", fakeResolver);
}, 90_000);

afterAll(async () => {
  await browser?.close();
  if (CHROME && FAKE_DIR) {
    await owner.query("DELETE FROM trend WHERE slug LIKE $1", [`${TAG}-%`]);
    rmSync(WORK, { recursive: true, force: true });
  }
  await owner.end();
});

describe.skipIf(!CHROME || !FAKE_DIR)(
  "yönetim: kapak görseli (gerçek tarayıcı, sahte depo)",
  () => {
    beforeEach(async () => {
      await page.setCookie(BASE, "session", token);
      rmSync(join(FAKE_DIR, ".fail-put"), { force: true });
    });

    it("liste: eski kapak 'Kaynak kaydı eksik' rozeti ve filtre", async () => {
      await page.goto(`${BASE}/yonetim/trendler`);
      await until(page, `document.body.innerText.includes(${JSON.stringify(`${TAG} eski`)})`);
      expect(await text(page)).toContain("Kaynak kaydı eksik");
      await page.goto(`${BASE}/yonetim/trendler?kapak=eksik`);
      const t = await text(page);
      expect(t).toContain(`${TAG} eski`);
      expect(t).not.toContain(`${TAG} yeni`);
      await shot(page, "01-liste-kapak-filtre");
    });

    it("eski kapak: rozet, kaynak kaydı eksik; legacy_url yalnız bu kapakta seçilebilir", async () => {
      await openEditor("eski");
      expect(await text(page)).toContain("Kaynak kaydı eksik");
      const kinds = await page.evaluate<string[]>(
        `[...document.querySelectorAll("[data-testid=cover-kind] option")].map((o) => o.value)`,
      );
      expect(kinds).toContain("legacy_url");
      // Açılmayan dış adres: nötr placeholder ve anlaşılır hata; kaynak alanları yine kullanılabilir.
      await until(page, 'document.querySelector("[data-testid=cover-broken]")');
      expect(await text(page)).toContain("Kapak görseli yüklenemedi");
      expect(
        await page.evaluate<boolean>('!document.querySelector("[data-testid=focal-picker]")'),
      ).toBe(true);
      await shot(page, "02-eski-kapak");
      await openEditor("yeni");
      expect(await text(page)).toContain("Özel kapak yok");
    });

    it("yükleme alanı: kısıtlar görünür, klavyeyle odaklanır, sürükle-bırak çalışır", async () => {
      await openEditor("yeni");
      const t = await text(page);
      expect(t).toContain("En çok 5 MB");
      expect(t).toContain("JPEG, PNG, WebP veya AVIF");
      expect(t).toContain("1200×800");
      // Gizli girdi odaklanabilir (display:none değil) ve açıklamaya bağlı.
      const a11y = await page.evaluate<{ focusable: boolean; described: boolean }>(`(() => {
      const i = document.querySelector("[data-testid=cover-file]"); i.focus();
      return { focusable: document.activeElement === i, described: Boolean(document.getElementById(i.getAttribute("aria-describedby"))) };
    })()`);
      expect(a11y).toEqual({ focusable: true, described: true });
      await shot(page, "02b-yukleme-alani");
      // Sürükle-bırak: sayfada üretilen gerçek bir JPEG dosyası bırakılır.
      await page.evaluate(`(async () => {
      const c = document.createElement("canvas"); c.width = 1800; c.height = 1200;
      const g = c.getContext("2d"); g.fillStyle = "#c0392b"; g.fillRect(0, 0, 900, 1200); g.fillStyle = "#2c5aa0"; g.fillRect(900, 0, 900, 1200);
      const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
      const dt = new DataTransfer(); dt.items.add(new File([blob], "birakilan.jpg", { type: "image/jpeg" }));
      const zone = document.querySelector("[data-testid=cover-dropzone]");
      zone.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
      zone.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
    })()`);
      await until(page, 'document.querySelector("[data-testid=focal-picker]")');
      expect(await text(page)).toContain("birakilan.jpg");
      await shot(page, "02c-birakilan-dosya");
    });

    it("istemci tarafı: küçük görsel reddedilir, farklı oran uyarı verir", async () => {
      await openEditor("yeni");
      await pick(await makeImage("kucuk.jpg", 900, 600));
      await until(page, 'document.querySelector("[data-testid=cover-file-error]")');
      expect(await text(page)).toContain("1200×800");
      await pick(await makeImage("dar.jpg", 1600, 1200));
      await until(page, 'document.querySelector("[data-testid=cover-file-warning]")');
      expect(await text(page)).toContain("3:2");
      await shot(page, "03-oran-uyarisi");
    });

    it("yükleme: kaynak alanları koşullu, odak (işaretçi+klavye), dört önizleme, kayıt ve public", async () => {
      await openEditor("yeni");
      await pick(await makeImage("ana.jpg", 1800, 1200));
      await until(page, 'document.querySelector("[data-testid=focal-picker]")');
      // Kaynak türü seçilmeden gönderilemez; koşullu alanlar.
      expect(
        await page.evaluate<boolean>(
          '[...document.querySelectorAll("button")].some((b) => b.textContent.trim().startsWith("Yükle") && !b.disabled)',
        ),
      ).toBe(false);
      await setValue(page, "[data-testid=cover-kind]", "ai_generated");
      await until(page, 'document.querySelector("[data-testid=cover-ai-model]")');
      expect(
        await page.evaluate<boolean>('!document.querySelector("[data-testid=cover-license]")'),
      ).toBe(true);
      await setValue(page, "[data-testid=cover-kind]", "licensed");
      await until(page, 'document.querySelector("[data-testid=cover-license]")');
      expect(
        await page.evaluate<boolean>('!document.querySelector("[data-testid=cover-ai-model]")'),
      ).toBe(true);
      expect(await text(page)).toContain("Hak/lisans referansı");
      // Önizlemeler: dört oran.
      for (const id of ["4-5", "7-5", "1-1", "4-3"]) {
        expect(
          await page.evaluate<boolean>(
            `Boolean(document.querySelector("[data-testid=preview-${id}]"))`,
          ),
        ).toBe(true);
      }
      // İşaretçi: sağ üst bölgeye tıkla (sentetik işaretçi olayı).
      await page.evaluate(`(() => {
      const el = document.querySelector("[data-testid=focal-picker]");
      const r = el.getBoundingClientRect();
      const o = { bubbles: true, clientX: r.left + r.width * 0.8, clientY: r.top + r.height * 0.25, pointerId: 7 };
      el.dispatchEvent(new PointerEvent("pointerdown", o)); el.dispatchEvent(new PointerEvent("pointerup", o));
    })()`);
      await until(page, 'document.querySelector("[data-testid=focal-x]").value === "80"');
      expect(
        await page.evaluate<string>('document.querySelector("[data-testid=focal-y]").value'),
      ).toBe("25");
      // Klavye: 5 kez sağ ok (+5), Shift+aşağı (+10).
      await page.evaluate(`(() => {
      const h = document.querySelector("[data-testid=focal-handle]"); h.focus();
      for (let i = 0; i < 5; i++) h.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
      h.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", shiftKey: true, bubbles: true, cancelable: true }));
    })()`);
      await until(page, 'document.querySelector("[data-testid=focal-x]").value === "85"');
      expect(
        await page.evaluate<string>('document.querySelector("[data-testid=focal-y]").value'),
      ).toBe("35");
      expect(
        await page.evaluate<string>(
          'document.querySelector("[data-testid=preview-4-5] img").style.objectPosition',
        ),
      ).toBe("85% 35%");
      await fillLicensed();
      await shot(page, "04-yukleme-formu");
      await clickButton(page, "Yükle ve kaydet");
      await eventually(
        async () => (await trendRow(trendIds.yeni as number)).hero_source_kind === "licensed",
      );
      const row = await trendRow(trendIds.yeni as number);
      expect(row.hero_focal_x).toBeCloseTo(0.85, 3);
      expect(row.hero_focal_y).toBeCloseTo(0.35, 3);
      expect(row.hero_license_ref).toBe("LIC-2026-001");
      expect(String(row.hero_media_key)).toMatch(
        new RegExp(`^trends/t${trendIds.yeni}/[0-9a-f]{32}\\.webp$`),
      );
      expect(String(row.hero_image_url)).toMatch(/^https:\/\/fake-media\.test\/trends\//);
      expect(existsSync(join(FAKE_DIR, String(row.hero_media_key)))).toBe(true);
      const audit = await q<{ after: unknown; reason: string | null }>(
        "SELECT after, reason FROM admin_audit_event WHERE action = 'trends.cover_upload' AND target_id = $1 ORDER BY id DESC LIMIT 1",
        [String(trendIds.yeni)],
      );
      expect(audit).toHaveLength(1);
      expect(JSON.stringify(audit[0]?.after)).not.toContain("LIC-2026-001");
      expect(JSON.stringify(audit[0]?.after)).not.toContain("Örnek Ajans");
      // Sayfa yenilendi: mevcut kapak görünür, kayıt kalıcı.
      await until(
        page,
        'document.querySelector("[data-testid=cover-panel]")?.innerText.includes("Lisanslı")',
      );
      await shot(page, "05-yukleme-sonrasi");

      // Public: özel kapak odak noktasıyla; görsel gerçekten yüklendi.
      await page.setViewport({ width: 1280, height: 1000 });
      await page.goto(`${BASE}/trendler`);
      await openAll(page);
      await until(page, `document.body.innerText.includes(${JSON.stringify(`${TAG} yeni`)})`);
      // Tembel yükleme: kartı görünüme getirip görselin gerçekten yüklenmesini bekle.
      await page.evaluate(`${cardOf(`${TAG}-yeni`)}?.scrollIntoView({ block: "center" })`);
      await until(
        page,
        `${cardOf(`${TAG}-yeni`)}?.querySelector("img")?.naturalWidth > 0`,
        10_000,
      ).catch(() => undefined);
      const pub = await page.evaluate<{
        pos: string;
        kind: string | null;
        loaded: boolean;
        fit: string;
      } | null>(`(() => {
      const card = ${cardOf(`${TAG}-yeni`)}; const img = card?.querySelector("img"); if (!img) return null;
      const cs = getComputedStyle(img);
      return { pos: cs.objectPosition, kind: img.closest("[data-kind]")?.getAttribute("data-kind") ?? null,
               loaded: img.complete && img.naturalWidth > 0, fit: cs.objectFit };
    })()`);
      expect(pub).not.toBeNull();
      expect(pub?.kind).toBe("cover");
      expect(pub?.fit).toBe("cover");
      expect(pub?.pos).toBe("85% 35%");
      expect(pub?.loaded).toBe(true);
      await shot(page, "06-public-odakli-kapak");
    });

    it("kapağı olmayan koleksiyon otomatik kolaj/ürün düzenini korur; eski kapak merkezde kalır", async () => {
      await page.goto(`${BASE}/trendler`);
      await openAll(page);
      await until(page, `document.body.innerText.includes(${JSON.stringify(`${TAG} eski`)})`);
      const old = await page.evaluate<string | null>(`(() => {
      const img = ${cardOf(`${TAG}-eski`)}?.querySelector("img"); return img ? getComputedStyle(img).objectPosition : null; })()`);
      expect(old).toBe("50% 50%");
    });

    it("odak ve kaynak kaydı değiştirme (görsel yüklemeden) + kapağı kaldırma", async () => {
      await openEditor("yeni");
      await setValue(page, "[data-testid=focal-x]", "20");
      await setValue(page, "[data-testid=focal-y]", "60");
      await setValue(page, "[data-testid=cover-reason]", REASON);
      await clickButton(page, "Odak ve kaynak kaydını kaydet");
      await eventually(
        async () =>
          Math.abs(Number((await trendRow(trendIds.yeni as number)).hero_focal_x) - 0.2) < 0.001,
      );
      const keyBefore = (await trendRow(trendIds.yeni as number)).hero_media_key;
      await openEditor("yeni");
      await setValue(page, "[data-testid=cover-reason]", REASON);
      await clickButton(page, "Kapağı kaldır"); // onay penceresini açar
      await until(page, "document.querySelector('dialog[open]')");
      await page.evaluate(
        `(() => { const b = [...document.querySelectorAll("dialog[open] button")].find((x) => x.textContent.trim() === "Kapağı kaldır"); if (!b) throw new Error("onay düğmesi yok"); b.click(); })()`,
      );
      await eventually(
        async () => (await trendRow(trendIds.yeni as number)).hero_image_url === null,
      );
      const cleared = await trendRow(trendIds.yeni as number);
      expect(cleared.hero_source_kind).toBeNull();
      expect(cleared.hero_focal_x).toBeNull();
      // Dosya silinmez (karar 0318); kolaja dönüş public'te görünür.
      expect(existsSync(join(FAKE_DIR, String(keyBefore)))).toBe(true);
      await page.goto(`${BASE}/trendler`);
      await openAll(page);
      await until(page, `document.body.innerText.includes(${JSON.stringify(`${TAG} yeni`)})`);
      const kind = await page.evaluate<string | null>(`(() => {
      return ${cardOf(`${TAG}-yeni`)}?.querySelector("[data-kind]")?.getAttribute("data-kind") ?? null; })()`);
      expect(kind).not.toBe("cover");
    });

    it("depo arızası: anlaşılır hata, DB değişmez", async () => {
      writeFileSync(join(FAKE_DIR, ".fail-put"), "");
      await openEditor("hata");
      await pick(await makeImage("hata.jpg", 1800, 1200));
      await until(page, 'document.querySelector("[data-testid=focal-picker]")');
      await fillLicensed();
      await clickButton(page, "Yükle ve kaydet");
      await until(page, 'document.querySelector("[data-testid=cover-message]")');
      expect(await text(page)).toContain("depoya yazılamadı");
      expect((await trendRow(trendIds.hata as number)).hero_image_url).toBeNull();
      await shot(page, "07-depo-hatasi");
    });

    it("çakışma: form açıkken kapak başka yerden değişirse reddedilir", async () => {
      await openEditor("catisma");
      await pick(await makeImage("catisma.jpg", 1800, 1200));
      await until(page, 'document.querySelector("[data-testid=focal-picker]")');
      await fillLicensed();
      await q(
        "UPDATE trend SET hero_image_url = 'https://baska.test.example/x.jpg' WHERE id = $1",
        [trendIds.catisma],
      );
      await clickButton(page, "Yükle ve kaydet");
      await until(page, 'document.querySelector("[data-testid=cover-message]")');
      expect(await text(page)).toContain("Kapak bu arada değişti");
      expect((await trendRow(trendIds.catisma as number)).hero_image_url).toBe(
        "https://baska.test.example/x.jpg",
      );
      await shot(page, "08-cakisma");
    });

    it("srcset genişlikleri gerçek dosyalarla birebir: dikey, yatay küçük ve 1600 px master", {
      timeout: 120_000,
    }, async () => {
      const uploaded: Record<string, string> = {};
      for (const [key, name, w, h] of [
        ["dikey", "dikey.jpg", 900, 1400],
        ["kucuk", "kucuk.jpg", 1200, 800],
      ] as const) {
        await openEditor(key);
        await pick(await makeImage(name, w, h));
        await until(page, 'document.querySelector("[data-testid=focal-picker]")');
        await fillLicensed();
        await clickButton(page, "Yükle ve kaydet");
        await eventually(
          async () => (await trendRow(trendIds[key] as number)).hero_source_kind === "licensed",
        );
        const r = await q<{ hero_media_key: string; hero_media_width: number }>(
          "SELECT hero_media_key, hero_media_width FROM trend WHERE id = $1",
          [trendIds[key]],
        );
        uploaded[key] = String(r[0]?.hero_media_key);
        expect(r[0]?.hero_media_width).toBe(w); // master büyütülmez, gerçek genişlik kaydedilir
      }
      const live = await browser.newPage();
      await live.setCookie(BASE, "session", token);
      await live.setCookie(BASE, "cookie_consent", consent);
      await live.send("Network.setCacheDisabled", { cacheDisabled: true });
      await live.serveHost("fake-media.test", fakeResolver);
      const expectations: Record<string, number[]> = { dikey: [480, 900], kucuk: [480, 960, 1200] };
      for (const { w, dpr } of [
        { w: 390, dpr: 1 },
        { w: 1440, dpr: 2 },
        { w: 1440, dpr: 3 },
      ]) {
        misses.length = 0;
        await live.setViewport({ width: w, height: 900, dpr });
        live.requestedUrls.length = 0;
        await live.goto(`${BASE}/trendler`);
        await openAll(live);
        await until(live, "document.querySelectorAll('article img').length >= 2");
        await live.evaluate(
          `(async () => { for (const i of document.querySelectorAll("article img")) { i.scrollIntoView({ block: "center" }); await new Promise((r) => setTimeout(r, 80)); } })()`,
        );
        await new Promise((r) => setTimeout(r, 500));
        for (const key of ["dikey", "kucuk"]) {
          const masterName = (uploaded[key] as string).split("/").pop() as string;
          const info = await live.evaluate<{
            srcset: string;
            cur: string;
            nw: number;
          } | null>(`(() => {
          const i = [...document.querySelectorAll("article img")].find((x) => (x.getAttribute("src") || "").endsWith(${JSON.stringify(masterName)}));
          return i ? { srcset: i.getAttribute("srcset") || "", cur: i.currentSrc, nw: i.naturalWidth } : null; })()`);
          expect(info, `${key} kartı`).not.toBeNull();
          const pairs = (info?.srcset ?? "").split(",").map((x) => x.trim().split(" ")) as [
            string,
            string,
          ][];
          // Bildirilen genişlikler tam olarak üretilen dosyalar; her biri GERÇEK piksel genişliğiyle aynı.
          expect(pairs.map(([, d]) => Number.parseInt(d, 10))).toEqual(expectations[key]);
          for (const [url, d] of pairs) {
            const file = join(FAKE_DIR, new URL(url).pathname.replace(/^\/+/, ""));
            expect((await sharp(readFileSync(file)).metadata()).width, `${key} ${d}`).toBe(
              Number.parseInt(d, 10),
            );
          }
          expect(info?.nw).toBeGreaterThan(0);
          // Seçilen aday bildirilenlerden biri; var olmayan (örn. dikey için 960) hiç istenmedi.
          expect(pairs.map(([u]) => u)).toContain(info?.cur);
        }
        expect(misses, `${w}@${dpr}x: 404 alan istek`).toEqual([]);
        const dikekRequested = live.requestedUrls.filter((u) =>
          u.includes((uploaded.dikey as string).replace(/\.webp$/, "-960")),
        );
        expect(dikekRequested).toEqual([]);
      }
    });

    it("duyarlı görsel: türevler, srcset/sizes seçimi, ağ istekleri ve geri dönüş", {
      timeout: 120_000,
    }, async () => {
      // 1) Gerçek yükleme (UI) -> master + 480/960 türev nesneleri.
      await openEditor("duyarli");
      await pick(await makeImage("duyarli.jpg", 2400, 1600));
      await until(page, 'document.querySelector("[data-testid=focal-picker]")');
      await fillLicensed();
      await clickButton(page, "Yükle ve kaydet");
      await eventually(
        async () => (await trendRow(trendIds.duyarli as number)).hero_source_kind === "licensed",
      );
      const hero = await trendRow(trendIds.duyarli as number);
      const masterKey = String(hero.hero_media_key);
      const base = masterKey.replace(/\.webp$/, "");
      const widths: Record<string, number> = {};
      for (const [label, key] of [
        ["480", `${base}-480.webp`],
        ["960", `${base}-960.webp`],
        ["master", masterKey],
      ] as const) {
        expect(existsSync(join(FAKE_DIR, key)), key).toBe(true);
        widths[label] = (await sharp(readFileSync(join(FAKE_DIR, key))).metadata()).width ?? 0;
      }
      expect(widths).toEqual({ "480": 480, "960": 960, master: 1600 });
      const sizesOnDisk = [`${base}-480.webp`, `${base}-960.webp`, masterKey].map(
        (k) => readFileSync(join(FAKE_DIR, k)).length,
      );
      expect(sizesOnDisk[0]).toBeLessThan(sizesOnDisk[1] as number);
      expect(sizesOnDisk[1]).toBeLessThan(sizesOnDisk[2] as number);
      // 2) Her vitrin koleksiyonuna AYRI anahtarlı kopya ver (Chrome aynı sayfada zaten yüklenmiş adayı yeniden
      //    kullanır; gerçekte her kapak ayrı dosyadır). Dosyalar kopyalanır, kayıt buna bağlanır.
      const vitrin = await q<{ id: string; slug: string }>(
        "SELECT id, slug FROM trend WHERE slug LIKE $1 ORDER BY id",
        [`${TAG}-vitrin%`],
      );
      const origin = String(hero.hero_image_url).replace(masterKey, "");
      for (const [i, t] of vitrin.entries()) {
        const hash = createHash("md5").update(`${TAG}-${i}`).digest("hex");
        const newKey = `trends/t${t.id}/${hash}.webp`;
        const newBase = newKey.replace(/\.webp$/, "");
        mkdirSync(join(FAKE_DIR, `trends/t${t.id}`), { recursive: true });
        cpSync(join(FAKE_DIR, masterKey), join(FAKE_DIR, newKey));
        cpSync(join(FAKE_DIR, `${base}-480.webp`), join(FAKE_DIR, `${newBase}-480.webp`));
        cpSync(join(FAKE_DIR, `${base}-960.webp`), join(FAKE_DIR, `${newBase}-960.webp`));
        await q(
          `UPDATE trend SET hero_image_url = $2, hero_media_key = $3, hero_media_width = 1600, hero_focal_x = 0.3, hero_focal_y = 0.6,
                hero_source_kind = 'original', featured = (slug = $4) WHERE id = $1`,
          [t.id, `${origin}${newKey}`, newKey, `${TAG}-vitrin1`],
        );
      }
      await q("UPDATE trend SET hero_focal_x = 0.3, hero_focal_y = 0.6 WHERE id = ANY($1)", [
        [trendIds.duyarli, trendIds.dikey, trendIds.kucuk],
      ]);
      const idle = () => new Promise((r) => setTimeout(r, 400));
      const rows: string[] = [];
      // Yönetim sayfası master'ı önbelleğe aldı; Chrome önbellekteki adayı tercih eder. Temiz sekme + önbellek kapalı.
      const live = await browser.newPage();
      await live.setCookie(BASE, "session", token);
      await live.setCookie(BASE, "cookie_consent", consent);
      await live.send("Network.setCacheDisabled", { cacheDisabled: true });
      // CLS: yerleşim kayması puanı (kapaklar en-boy kutusunda; görsel gelince kayma olmamalı).
      await live.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `window.__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });`,
      });
      await live.serveHost("fake-media.test", fakeResolver);
      const cases = [
        { w: 390, dpr: 3 },
        { w: 390, dpr: 1 },
        { w: 820, dpr: 2 },
        { w: 1440, dpr: 1 },
        { w: 1440, dpr: 2 },
      ];
      for (const { w, dpr } of cases) {
        await live.setViewport({ width: w, height: 900, dpr });
        live.requestedUrls.length = 0;
        await live.goto(`${BASE}/trendler`);
        // CLS: ilk yüklemede (ekran üstü kartlar), etkileşim olmadan.
        await until(live, "document.querySelector('article img')");
        await idle();
        const cls = await live.evaluate<number>("window.__cls");
        rows.push(`   CLS=${cls.toFixed(4)}`);
        expect(cls, `${w}@${dpr}x CLS`).toBeLessThan(0.02);
        await openAll(live);
        await until(live, "document.querySelectorAll('article img').length > 0");
        // Tembel görselleri sırayla görünüme getir.
        await live.evaluate(
          `(async () => { for (const i of document.querySelectorAll("article img")) { i.scrollIntoView({ block: "center" }); await new Promise((r) => setTimeout(r, 80)); } })()`,
        );
        await idle();
        const cards = await live.evaluate<
          {
            ctx: string;
            css: number;
            src: string;
            natural: number;
            pos: string;
            ratio: number;
            loading: string;
            srcset: boolean;
          }[]
        >(`(() => {
        const out = [];
        for (const img of document.querySelectorAll("article img")) {
          const a = img.closest("article"); const cls = a?.className ?? "";
          const ctx = cls.includes("feature") ? "feature" : cls.includes("plain") ? "plain" : cls.includes("compact") ? "compact" : "other";
          if (!img.currentSrc.includes("fake-media.test")) continue;
          const r = img.getBoundingClientRect();
          out.push({ ctx, css: Math.round(r.width), src: img.currentSrc.split("/").pop(), natural: img.naturalWidth,
            pos: getComputedStyle(img).objectPosition, ratio: Math.round((r.width / r.height) * 100) / 100,
            loading: img.loading, srcset: Boolean(img.srcset) });
        }
        return out; })()`);
        expect(cards.length, `${w}@${dpr}x kapaklı kart`).toBeGreaterThan(0);
        const fetched = new Set(
          live.requestedUrls
            .filter((u) => u.includes("fake-media.test"))
            .map((u) => u.split("/").pop()),
        );
        for (const c of cards) {
          expect(c.srcset).toBe(true);
          expect(c.natural).toBeGreaterThan(0);
          expect(c.pos).toBe("30% 60%"); // odak noktası türevde de korunur
          const need = c.css * dpr;
          // Seçilen türev ihtiyacı karşılar (ya da en büyük adaydır) ve bir basamaktan fazla büyük değildir.
          const chosen = c.src.includes("-480") ? 480 : c.src.includes("-960") ? 960 : 1600;
          if (chosen < 1600)
            expect(chosen, `${w}@${dpr}x ${c.ctx}`).toBeGreaterThanOrEqual(
              Math.min(need, 960) * 0.9,
            );
          rows.push(
            `${w}@${dpr}x ${c.ctx.padEnd(7)} css=${String(c.css).padStart(4)} ihtiyaç=${String(need).padStart(4)}px -> ${chosen}w (${c.src.slice(-12)}) loading=${c.loading}`,
          );
        }
        // Kart başına yalnız seçilen aday indirilir: aynı sayfada üç adayın hepsi birden çekilmemeli.
        const kinds = new Set(
          [...fetched].map((f) =>
            String(f).includes("-480") ? "480" : String(f).includes("-960") ? "960" : "master",
          ),
        );
        rows.push(`   ağ: ${[...kinds].sort().join(",")} (${fetched.size} istek)`);
        await shot(live, `11-duyarli-${w}-${dpr}x`);
      }
      console.log(`\nSRCSET ÖLÇÜMÜ\n${[...new Set(rows)].join("\n")}`);

      // 3) Türev kaybolursa (404) önce master denenir; kapak düşmez.
      await live.setViewport({ width: 390, height: 900, dpr: 1 });
      rmSync(join(FAKE_DIR, `${base}-480.webp`), { force: true });
      rmSync(join(FAKE_DIR, `${base}-960.webp`), { force: true });
      await live.goto(`${BASE}/trendler`);
      await openAll(live);
      await until(
        live,
        `(() => { const i = [...document.querySelectorAll("article img")].find((x) => (x.getAttribute("src") || "").endsWith(${JSON.stringify(masterKey.split("/").pop())}));
          if (!i) return false; i.scrollIntoView({ block: "center" });
          return i.currentSrc.endsWith(${JSON.stringify(masterKey.split("/").pop())}) && i.naturalWidth > 0; })()`,
        15_000,
      );
      expect(
        await live.evaluate<number>(
          `document.querySelectorAll("article [data-kind=cover] img").length`,
        ),
      ).toBeGreaterThan(0);
      // 4) Eski kapak (anahtarsız dış adres): srcset yok, tek adres.
      const legacy = await live.evaluate<boolean>(
        `(() => { const i = [...document.querySelectorAll("article img")].find((x) => x.src.includes("legacy.test")); return i ? !i.srcset : true; })()`,
      );
      expect(legacy).toBe(true);
      await page.setViewport({ width: 1280, height: 1000, dpr: 1 });
    });

    it("duyarlı düzen: 390 ve 820 px'te yatay taşma yok (açık/koyu)", async () => {
      for (const scheme of ["light", "dark"] as const) {
        await page.setColorScheme(scheme);
        for (const width of [390, 820, 1440]) {
          await page.setViewport({ width, height: 1000, touch: width < 500 });
          await openEditor("eski");
          const overflow = await page.evaluate<boolean>(
            "document.documentElement.scrollWidth > document.documentElement.clientWidth + 1",
          );
          expect(overflow, `${scheme} ${width}`).toBe(false);
          await shot(page, `09-editor-${scheme}-${width}`);
        }
      }
      await page.setColorScheme("light");
      await page.setViewport({ width: 1280, height: 1000 });
    });
  },
);
