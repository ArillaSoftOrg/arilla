/**
 * Baslik - ozellik tablosu celiskileri (karar 0285). SAF, kural tabanli, model YOK.
 *
 * Basligi otomatik dogru kabul ETMEZ: celiski yalnizca BAYRAK olarak uretilir (`title_value` ve
 * `spec_value` ikisi de saklanir); hicbir alan silinmez ya da ustun sayilmaz (0232 §3: "celiskide
 * basliga oncelik" karari tuketim aninda, bayrakla birlikte verilir). Kurallar dar ve temkinlidir:
 * emin olunamayan durumda bayrak URETILMEZ (yanlis alarm, kacirmaktan pahalidir).
 *
 * Kapsam disi (bu surumde): aciklama - ozellik karsilastirmasi (anlamsal; ayri is), JSON-LD rengi.
 */
import type { TrendyolRichAttribute } from "./extract-trendyol-rich.ts";

export const CONSISTENCY_RULE_VERSION = 1;

export type ConsistencyKind = "ssd_capacity" | "ram_capacity" | "screen_inch" | "base_color";

export interface ConsistencyFlag {
  kind: ConsistencyKind;
  field: string;
  titleValue: string;
  specValue: string;
  ruleVersion: typeof CONSISTENCY_RULE_VERSION;
}

const fold = (s: string): string =>
  s
    .toLocaleLowerCase("tr-TR")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ş/g, "s")
    .replace(/ü/g, "u")
    .replace(/\s+/g, " ")
    .trim();

const toGb = (n: number, unit: string): number => (/^t/i.test(unit) ? n * 1024 : n);

/** "16 GB", "1TB", "1 tb" -> GB; yoksa null. */
function capacityGb(value: string): number | null {
  const m = /(\d{1,4}(?:[.,]\d)?)\s*(gb|tb)\b/i.exec(value);
  return m?.[1] && m[2] ? toGb(Number(m[1].replace(",", ".")), m[2]) : null;
}

const attr = (rows: readonly TrendyolRichAttribute[], pattern: RegExp) =>
  rows.find((r) => pattern.test(fold(r.keyName)));

const BASE_COLORS = [
  "siyah",
  "beyaz",
  "mavi",
  "kirmizi",
  "yesil",
  "sari",
  "gri",
  "pembe",
  "mor",
  "turuncu",
  "kahverengi",
  "lacivert",
  "bej",
  "bordo",
];

const colorsIn = (s: string): string[] => {
  const f = fold(s);
  return BASE_COLORS.filter((c) => new RegExp(`(^|[^a-z])${c}([^a-z]|$)`).test(f));
};

export function consistencyFlags(
  title: string,
  attributes: readonly TrendyolRichAttribute[],
): ConsistencyFlag[] {
  const flags: ConsistencyFlag[] = [];
  const push = (kind: ConsistencyKind, field: string, titleValue: string, specValue: string) =>
    flags.push({ kind, field, titleValue, specValue, ruleVersion: CONSISTENCY_RULE_VERSION });

  // SSD: baslikta "1TB SSD" / "SSD 512 GB" varsa SSD ozelligi ayni kapasiteyi vermeli.
  const ssdTitle =
    /(\d{1,4}\s*(?:gb|tb))\s*ssd/i.exec(title) ?? /ssd\s*(\d{1,4}\s*(?:gb|tb))/i.exec(title);
  const ssd = attr(attributes, /^ssd/);
  if (ssdTitle?.[1] && ssd) {
    const t = capacityGb(ssdTitle[1]);
    const s = capacityGb(ssd.valueName);
    const absent = /\byok\b/.test(fold(ssd.valueName));
    if (t != null && (absent || (s != null && s !== t))) {
      push("ssd_capacity", ssd.keyName, ssdTitle[1], ssd.valueName);
    }
  }

  // RAM: yalniz baslikta acikca "16GB RAM" / "RAM 16 GB" yazilmissa.
  const ramTitle = /(\d{1,3}\s*gb)\s*ram/i.exec(title) ?? /ram\s*(\d{1,3}\s*gb)/i.exec(title);
  const ram = attr(attributes, /^ram/);
  if (ramTitle?.[1] && ram) {
    const t = capacityGb(ramTitle[1]);
    const s = capacityGb(ram.valueName);
    if (t != null && s != null && s !== t)
      push("ram_capacity", ram.keyName, ramTitle[1], ram.valueName);
  }

  // Ekran: baslikta inc (16", 15.6 inc) ve "Ekran Boyutu" ozelligi 0,3 inctan fazla ayriliyorsa.
  const inchTitle = /(\d{1,2}(?:[.,]\d)?)\s*(?:"|''|inc|inç|inch)/i.exec(title);
  const screen = attr(attributes, /^ekran boyutu$/);
  const inchSpec = screen ? /(\d{1,2}(?:[.,]\d{1,2})?)/.exec(screen.valueName) : null;
  if (inchTitle?.[1] && screen && inchSpec?.[1]) {
    const t = Number(inchTitle[1].replace(",", "."));
    const s = Number(inchSpec[1].replace(",", "."));
    if (Math.abs(t - s) > 0.3) push("screen_inch", screen.keyName, inchTitle[1], screen.valueName);
  }

  // Renk: baslik ve "Renk" ozelligi TEMEL renk adi iceriyor ve kume ortusmuyorsa.
  const color = attr(attributes, /^renk$/);
  if (color) {
    const t = colorsIn(title);
    const s = colorsIn(color.valueName);
    if (t.length > 0 && s.length > 0 && !t.some((c) => s.includes(c))) {
      push("base_color", color.keyName, t.join(", "), color.valueName);
    }
  }
  return flags;
}
