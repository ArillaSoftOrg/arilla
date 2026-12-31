/**
 * Runs only after the admin presses "Başlat" on the discounted products page. One request at a
 * time with a pause between them. A refusal or a bot check stops the run; it is never worked
 * around. Progress survives a reload.
 */
import {
  cimriProductId,
  cimriRecord,
  type MarketRecord,
} from "@arilla/core/catalog-collection-cimri";

const LIMIT = 500;
const PAUSE_MS = 2000;
const MAX_PAGES = 100;
/** Consecutive unreadable products before stopping: the page shape has probably changed. */
const MAX_FAILURES = 5;

class Stopped extends Error {}

let running = false;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function request(url: string, init?: RequestInit): Promise<string> {
  await sleep(PAUSE_MS);
  if (!running) throw new Stopped("Durduruldu.");
  const response = await fetch(url, init);
  if (response.headers.has("cf-mitigated")) throw new Stopped("Doğrulama istendi; toplama durdu.");
  if (response.status === 403 || response.status === 429) {
    throw new Stopped(`Cimri isteği reddetti (${response.status}); toplama durdu.`);
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

async function product(path: string): Promise<MarketRecord | null> {
  const page = parse(await request(path));
  const jsonLd = [...page.querySelectorAll('script[type="application/ld+json"]')].map((s) =>
    JSON.parse(s.textContent ?? "null"),
  );
  const history = JSON.parse(
    await request("/api/cimri", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        queryName: "priceHistoryV2Query",
        variables: { productId: cimriProductId(path) },
        platform: "CIMRI_DESKTOP_V2",
      }),
    }),
  );
  return cimriRecord({ path, jsonLd, history, observedAt: new Date().toISOString() });
}

async function load(): Promise<Record<string, MarketRecord>> {
  return ((await chrome.storage.local.get("records")).records ?? {}) as Record<
    string,
    MarketRecord
  >;
}

async function collect(say: (text: string) => void): Promise<void> {
  const records = await load();
  let failures = 0;
  for (let number = 1; number <= MAX_PAGES && Object.keys(records).length < LIMIT; number++) {
    const listing = parse(await request(`/indirimli-urunler?page=${number}`));
    const paths = new Set(
      [...listing.querySelectorAll('a[href*="-fiyatlari,"]')]
        // Footer and menu links are popular products, not the discounted listing.
        .filter((a) => !a.closest("footer, nav"))
        .map((a) => new URL(a.getAttribute("href") ?? "", location.origin).pathname),
    );
    if (!paths.size) return say("Listede ürün okunamadı.");
    for (const path of paths) {
      const id = cimriProductId(path);
      if (!id || records[id]) continue;
      if (Object.keys(records).length >= LIMIT) break;
      try {
        const record = await product(path);
        if (!record) throw new Error("ürün verisi yok");
        records[id] = record;
        failures = 0;
        await chrome.storage.local.set({ records });
      } catch (error) {
        if (error instanceof Stopped) throw error;
        if (++failures >= MAX_FAILURES)
          throw new Stopped("Art arda okunamayan ürün; toplama durdu.");
      }
      say(`${Object.keys(records).length} / ${LIMIT} ürün`);
    }
  }
  say(`Bitti: ${Object.keys(records).length} ürün. Dosyayı indirin.`);
}

async function download(): Promise<void> {
  const lines = Object.values(await load()).map((r) => JSON.stringify(r));
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "application/jsonl" }));
  link.download = `cimri-${new Date().toISOString().slice(0, 10)}.jsonl`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function panel(): void {
  const box = document.createElement("div");
  box.style.cssText =
    "position:fixed;left:12px;bottom:12px;z-index:2147483647;background:Canvas;color:CanvasText;border:1px solid;border-radius:8px;padding:8px;font:13px sans-serif;display:flex;gap:6px;align-items:center";
  const status = document.createElement("span");
  const say = (text: string) => {
    status.textContent = text;
  };
  const button = (label: string, onClick: () => void) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.addEventListener("click", onClick);
    box.append(b);
  };
  button("Başlat", () => {
    if (running) return;
    running = true;
    say("Çalışıyor…");
    collect(say)
      .catch((error) => say(error instanceof Error ? error.message : String(error)))
      .finally(() => {
        running = false;
      });
  });
  button("Durdur", () => {
    running = false;
  });
  button("İndir", () => void download());
  box.append(status);
  document.body.append(box);
}

panel();
