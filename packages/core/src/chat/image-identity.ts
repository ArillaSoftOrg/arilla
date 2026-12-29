/**
 * Fotograftan cikan urun kimligi (karar 0339). Niyet cagrisinin AYNI ciktisindan gelir; ek model
 * cagrisi yoktur. Yalniz model yuksek guven bildirdiyse ve bir model/urun adi varsa "tam urun"
 * sorgusu uretilir. Benzerlik urun kimligi kaniti degildir: tam urun kademesine yalniz basligi
 * sorgunun TUM sozcuklerini tasiyan kayit girer.
 */
import { foldTurkish } from "../search/normalize.ts";

export const IMAGE_IDENTITY_MAX = 60;

export const IMAGE_IDENTITY_SCHEMA = {
  type: ["object", "null"],
  additionalProperties: false,
  required: ["brand", "model", "visible_text", "confidence"],
  properties: {
    brand: { type: ["string", "null"], maxLength: IMAGE_IDENTITY_MAX },
    model: { type: ["string", "null"], maxLength: IMAGE_IDENTITY_MAX },
    visible_text: { type: ["string", "null"], maxLength: IMAGE_IDENTITY_MAX },
    confidence: { type: "string", enum: ["high", "medium", "low"] },
  },
} as const;

/** Baglanti, e-posta ya da uzun rakam dizisi (telefon, kimlik, kart) tasiyan deger alinmaz. */
const UNSAFE_RE = /https?:\/\/|\bwww\.|@|\d[\d\s-]{6,}\d/i;

function clean(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  if (text === "" || text.length > IMAGE_IDENTITY_MAX || UNSAFE_RE.test(text)) return null;
  return text;
}

/** Katlanmis sozcukler; "'07" gibi yil ekleri basliklarda sik eksik oldugu icin atlanir. */
function words(text: string): string[] {
  return foldTurkish(text.replace(/['’]\d{2}\b/g, " "))
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** `image_identity` -> tam urun sorgusu; guven dusukse ya da urun adi yoksa `undefined`. */
export function exactQueryOf(raw: unknown): string | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
  const identity = raw as Record<string, unknown>;
  if (identity.confidence !== "high") return undefined;
  const name = clean(identity.model) ?? clean(identity.visible_text);
  if (name === null) return undefined;
  const brand = clean(identity.brand);
  const named = new Set(words(name));
  const query =
    brand !== null && !words(brand).every((word) => named.has(word)) ? `${brand} ${name}` : name;
  // Tek sozcuk ("Nike", "Classic") urunu belirlemez.
  return words(query).length >= 2 ? query : undefined;
}

/** Baslik, tam urun sorgusunun tum sozcuklerini tasiyor mu? */
export function titleMatchesExact(title: string, exactQuery: string): boolean {
  const have = new Set(words(title));
  const wanted = words(exactQuery);
  return wanted.length > 0 && wanted.every((word) => have.has(word));
}
