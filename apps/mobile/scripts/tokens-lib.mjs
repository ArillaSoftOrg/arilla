// Renk belirteci üretiminin saf mantığı (packages/ui/src/tokens.css -> src/ui/tokens.ts).
// Dosya sistemine dokunmaz; scripts/tokens.mjs okur/yazar, burası yalnızca dönüştürür.

const COLOR = /^(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))$/;

/**
 * Değerin tamamı tek bir var(--ad) ya da var(--ad, yedek) ise { target, fallback } döner
 * (yedek iç içe var() içerebilir); aksi halde null. Parantezler dengelenir.
 */
function parseVar(raw) {
  const head = /^var\(\s*--([a-zA-Z0-9-]+)\s*/.exec(raw);
  if (!head || !raw.endsWith(")")) return null;
  const rest = raw.slice(head[0].length, -1);
  let depth = 0;
  for (const ch of rest) {
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (depth < 0) return null; // var(...) kapanmadan bitmiş: tek bir var() değil
  }
  if (depth !== 0) return null;
  if (rest === "") return { target: head[1], fallback: undefined };
  if (!rest.startsWith(",")) return null; // var(--a) sonrası başka bir şey: bileşik değer
  return { target: head[1], fallback: rest.slice(1).trim() };
}

export const camel = (name) => name.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());

/** Yorumsuz CSS içinde `selector {` bloğunun gövdesi (ilk eşleşme). */
export function block(css, selector) {
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`tokens.css: ${selector} yok`);
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("}", open));
}

/** `--ad: değer;` bildirimleri: { ad: "değer" } (çözümlenmemiş, sırayı korur). */
export function declarations(body) {
  const out = {};
  for (const [, name, value] of body.matchAll(/--([a-zA-Z0-9-]+):\s*([^;]+);/g)) {
    out[name] = value.trim();
  }
  return out;
}

/**
 * Bir belirtecin değerini, verilen tema bağlamında (`context`) düz bir renge çözer.
 * - Renk değeri aynen döner.
 * - Tek başına var(--x) takma adı zincir boyunca çözülür; yedek (`var(--x, #fff)`) tanımsız
 *   referansta kullanılır.
 * - Renk olmayan sonuç (uzunluk, `color-mix`, bileşik değer) `null` döner: üretilmez.
 * - Döngü ve yedeksiz tanımsız referans hata fırlatır (üretim sessizce yanlış değer yazmaz).
 */
export function resolveColor(name, context, trail = []) {
  if (trail.includes(name)) {
    throw new Error(`tokens.css: döngüsel var() başvurusu: ${[...trail, name].join(" -> ")}`);
  }
  const raw = context[name];
  if (raw === undefined) {
    throw new Error(
      `tokens.css: tanımsız belirteç --${name}` +
        (trail.length ? ` (başvuran: ${trail.join(" -> ")})` : ""),
    );
  }
  return resolveValue(raw, context, [...trail, name]);
}

function resolveValue(raw, context, trail) {
  if (COLOR.test(raw)) return raw;
  const ref = parseVar(raw);
  if (!ref) return null;
  const { target, fallback } = ref;
  if (context[target] === undefined) {
    if (fallback === undefined) {
      throw new Error(
        `tokens.css: tanımsız belirteç --${target} (başvuran: ${trail.join(" -> ")})`,
      );
    }
    return resolveValue(fallback.trim(), context, trail);
  }
  return resolveColor(target, context, trail);
}

/** Bir bağlamdaki tüm belirteçlerin renk karşılığı: { camelAd: renk }. Renk olmayanlar yok. */
export function resolveAll(context) {
  const out = {};
  for (const name of Object.keys(context)) {
    const value = resolveColor(name, context);
    if (value !== null) out[camel(name)] = value;
  }
  return out;
}

/**
 * Açık ve koyu temayı kendi bağlamında çözer. Koyu bağlam, açık bildirimlerin üstüne koyu
 * geçersiz kılmaları bindirir. Anahtar kümesi iki temada aynı olmalıdır (mobilde `dark`,
 * `keyof typeof light` tipindedir): yalnız bir temada renge çözülen belirteç iki çıktıdan da
 * çıkarılır ve `skipped` içinde bildirilir.
 */
export function buildThemes(lightRaw, darkRaw) {
  const lightAll = resolveAll(lightRaw);
  const darkAll = resolveAll({ ...lightRaw, ...darkRaw });
  const light = {};
  const dark = {};
  const skipped = [];
  for (const key of new Set([...Object.keys(lightAll), ...Object.keys(darkAll)])) {
    if (key in lightAll && key in darkAll) {
      light[key] = lightAll[key];
      dark[key] = darkAll[key];
    } else {
      skipped.push(key);
    }
  }
  return { light, dark, skipped };
}

/** Biome'un biçimiyle aynı çıktı; CI farkı bununla yakalar. */
export function render(light, dark) {
  const body = (values) =>
    Object.entries(values)
      .map(([key, value]) => `  ${key}: "${value}",\n`)
      .join("");
  return `// ÜRETİLDİ: npm run tokens. Elle düzenleme; kaynak packages/ui/src/tokens.css.\nexport const light = {\n${body(light)}} as const;\nexport const dark: Record<keyof typeof light, string> = {\n${body(dark)}};\n`;
}

/**
 * CSS metinlerinden (yorumlar atılır) üretilen tokens.ts içeriği: tokens.css ve rol adlarını
 * taşıyan semantic.css. Sonraki dosya öncekinin belirteçlerine başvurabilir.
 */
export function generate(...cssTexts) {
  const lightRaw = {};
  const darkRaw = {};
  for (const text of cssTexts) {
    const css = text.replace(/\/\*[\s\S]*?\*\//g, "");
    Object.assign(lightRaw, declarations(block(css, ":root {")));
    Object.assign(darkRaw, declarations(block(css, ':root[data-theme="dark"]')));
  }
  const { light, dark, skipped } = buildThemes(lightRaw, darkRaw);
  return { text: render(light, dark), light, dark, skipped };
}
