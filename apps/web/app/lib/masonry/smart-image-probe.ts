import { analyzeProductBounds, type BoundsResult } from "./smart-image-analysis.ts";

/**
 * Akıllı ürün görseli, 3. adım (karar 0254): tarayıcıda, YALNIZ ekrana gelen
 * kartlar için tembel analiz. Sunucu, şema, model ya da ücretli API yok; orijinal
 * görsel değiştirilmez (ayrı bir `Image` yalnızca okunur).
 *
 * - Analiz küçük (96 px) bir canvas'ta yapılır; CORS izni vermeyen kaynakta
 *   `getImageData` hata verir → sonuç yok, çağıran orijinal görselle devam eder.
 * - Sonuç bellekte ve (varsa) `localStorage`'da önbelleklenir; aynı görsel yeniden
 *   hesaplanmaz. `localStorage` yoksa/dolduysa yalnız bellek kullanılır; akış buna bağlı değildir.
 * - Eşzamanlı en çok 4 analiz (karar 0306), boşta çalışır: toplu işlem yok.
 */

export interface SmartEntry {
  /** Görselin doğal genişlik/yükseklik oranı. */
  ratio: number;
  /** Ürün kutusu [x, y, w, h] ya da `null` (güvenli analiz sonucu yok). */
  box: [number, number, number, number] | null;
  /** Arka planın göreli parlaklığı 0..1 (yalnız `box` varken anlamlı). */
  lum?: number;
}

const STORAGE_KEY = "arilla.smartimg.v2";
const MAX_STORED = 400;
const SAMPLE_SIZE = 96;
const LOAD_TIMEOUT_MS = 8000;
const MAX_CONCURRENT = 4;

const memory = new Map<string, SmartEntry>();
/** Bu oturumda okunamayan kaynaklar (CORS vb.): tekrar denenmez, kalıcı yazılmaz. */
const unreadable = new Set<string>();
const inflight = new Map<string, Promise<SmartEntry | null>>();
let stored: Record<string, [number, ...number[]]> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | undefined;

function hashKey(src: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < src.length; i++) {
    h ^= src.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36) + src.length.toString(36);
}

function loadStore(): Record<string, [number, ...number[]]> {
  if (stored) return stored;
  stored = {};
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object") stored = parsed as typeof stored;
    }
  } catch {
    stored = {};
  }
  return stored ?? {};
}

function persistSoon() {
  if (persistTimer !== undefined) return;
  persistTimer = setTimeout(() => {
    persistTimer = undefined;
    try {
      const store = loadStore();
      const keys = Object.keys(store);
      for (const k of keys.slice(0, Math.max(0, keys.length - MAX_STORED))) delete store[k];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {
      // Kota dolu / erişim yok: yalnız bellek önbelleği.
    }
  }, 1000);
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** Eşzamanlı okunur: önbellek varsa ilk boyamadan önce çerçeve uygulanabilir (CLS'siz). */
export function getCachedEntry(src: string): SmartEntry | undefined {
  const key = hashKey(src);
  const hit = memory.get(key);
  if (hit) return hit;
  const row = loadStore()[key];
  if (!row || !Number.isFinite(row[0]) || row[0] <= 0) return undefined;
  const hasBox = row.length >= 5 && row.slice(1, 5).every(Number.isFinite);
  const entry: SmartEntry = {
    ratio: row[0],
    box: hasBox ? [row[1] as number, row[2] as number, row[3] as number, row[4] as number] : null,
    ...(hasBox && Number.isFinite(row[5]) ? { lum: row[5] as number } : {}),
  };
  memory.set(key, entry);
  return entry;
}

function remember(src: string, entry: SmartEntry) {
  const key = hashKey(src);
  memory.set(key, entry);
  const store = loadStore();
  delete store[key]; // en yeni sona (kırpma en eskiyi atar)
  store[key] = entry.box
    ? [
        round3(entry.ratio),
        round3(entry.box[0]),
        round3(entry.box[1]),
        round3(entry.box[2]),
        round3(entry.box[3]),
        round3(entry.lum ?? 1),
      ]
    : [round3(entry.ratio)];
  persistSoon();
}

function readPixels(image: HTMLImageElement): BoundsResult | null {
  const { naturalWidth: nw, naturalHeight: nh } = image;
  if (nw === 0 || nh === 0) return null;
  const scale = SAMPLE_SIZE / Math.max(nw, nh);
  const width = Math.max(8, Math.round(nw * scale));
  const height = Math.max(8, Math.round(nh * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0, width, height);
  try {
    const { data } = ctx.getImageData(0, 0, width, height);
    return analyzeProductBounds({ data, width, height });
  } catch {
    return null; // tainted canvas (CORS yok)
  }
}

let active = 0;
const waiting: Array<() => void> = [];

function acquire(): Promise<void> {
  if (active < MAX_CONCURRENT) {
    active++;
    return Promise.resolve();
  }
  return new Promise((resolve) => waiting.push(() => resolve()));
}

function release() {
  const next = waiting.shift();
  if (next) next();
  else active--;
}

function idle(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === "function")
      requestIdleCallback(() => resolve(), { timeout: 400 });
    else setTimeout(resolve, 0);
  });
}

function loadForAnalysis(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    const timer = setTimeout(() => finish(null), LOAD_TIMEOUT_MS);
    function finish(value: HTMLImageElement | null) {
      clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      resolve(value);
    }
    image.crossOrigin = "anonymous";
    image.referrerPolicy = "no-referrer";
    image.decoding = "async";
    image.onload = () => finish(image);
    image.onerror = () => finish(null);
    image.src = url;
  });
}

/**
 * `cacheKey`: kararlı anahtar (img'nin `src` özniteliği); `loadUrl`: gerçekte indirilecek
 * adres (`currentSrc`, tarayıcı önbelleğinden gelsin diye). Okunamazsa `null`.
 */
export function analyzeImage(cacheKey: string, loadUrl: string): Promise<SmartEntry | null> {
  const cached = getCachedEntry(cacheKey);
  if (cached) return Promise.resolve(cached);
  if (unreadable.has(cacheKey)) return Promise.resolve(null);
  const pending = inflight.get(cacheKey);
  if (pending) return pending;
  const job = (async () => {
    await acquire();
    try {
      await idle();
      const image = await loadForAnalysis(loadUrl);
      if (!image) {
        unreadable.add(cacheKey);
        return null;
      }
      const result = readPixels(image);
      if (!result) {
        unreadable.add(cacheKey);
        return null;
      }
      const entry: SmartEntry = {
        ratio: image.naturalWidth / image.naturalHeight,
        box:
          result.kind === "crop" ? [result.box.x, result.box.y, result.box.w, result.box.h] : null,
        ...(result.kind === "crop" ? { lum: result.backgroundLuminance } : {}),
      };
      remember(cacheKey, entry);
      return entry;
    } finally {
      release();
      inflight.delete(cacheKey);
    }
  })();
  inflight.set(cacheKey, job);
  return job;
}
