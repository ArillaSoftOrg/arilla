/**
 * Fotograftan cikan urun kimligi (karar 0340). Niyet cagrisinin AYNI ciktisindan gelir; ek model
 * cagrisi yoktur. Yalniz model yuksek guven bildirdiyse ve bir model/urun adi varsa "tam urun"
 * sorgusu uretilir. Benzerlik urun kimligi kaniti degildir: tam urun kademesine yalniz basligi
 * sorgunun TUM sozcuklerini tasiyan kayit girer.
 */
import { foldTurkish } from "../search/normalize.ts";
import { foldForMatch } from "../search/text-match.ts";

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

/**
 * Katlanmis sozcukler (Turkce harfler ASCII: "kisilik", "Seffaf" bolunmez); "'07" gibi yil ekleri basliklarda sik
 * eksik oldugu icin atlanir.
 */
export function identityWords(text: string): string[] {
  return foldForMatch(text.replace(/['’]\d{2}\b/g, " "))
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export type ImageIdentityConfidence = "high" | "medium" | "low";

/** Olcu/adet sozcukleri: tek basina urun adi degildir ("128 GB", "500 ml"). */
const UNIT_WORDS = new Set([
  "gb",
  "tb",
  "mb",
  "ml",
  "l",
  "lt",
  "kg",
  "gr",
  "g",
  "cm",
  "mm",
  "inc",
  "inch",
  "w",
  "v",
  "hz",
  "mah",
  "adet",
  "paket",
]);

/** En cok bu kadar urun adi ayristirilir; fazlasi aranmaz (kredi ve belirsizlik). */
export const MAX_IDENTITY_TARGETS = 2;

/**
 * Tek bir ad satirinda birden cok urun varsa ("A ve B", "A + B", "A, B", "A / B") ayri adlara boler (karar 0357).
 * Genel kural, kategoriye ozel degil. BOLMEZ: her parca bir urun adi gibi gorunmuyorsa (en az iki sozcuk ya da
 * rakamli bir model isareti; en az bir olcu olmayan harf sozcugu) ya da hicbir parcada model isareti (rakam) yoksa
 * ("Cay ve Kahve Seti", "Black & Decker BDCDD12", "iPhone 15, 128 GB" bolunmez).
 */
/** Ad tek bir paketi/seti anlatiyorsa ("MX Keys Mini Combo", "Kahve Seti") parcalara BOLUNMEZ: gercek urun setidir. */
const SET_WORDS = new Set([
  "combo",
  "set",
  "seti",
  "bundle",
  "kit",
  "takim",
  "takimi",
  "paket",
  "paketi",
  "pack",
]);

export function splitProductNames(text: string, options: { strict?: boolean } = {}): string[] {
  const whole = text.trim();
  if (identityWords(whole).some((word) => SET_WORDS.has(word))) return [whole];
  const parts = whole
    .split(/\s+(?:ve|and|ile)\s+|\s+[&+/]\s+|\s*[;,]\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length < 2 || parts.length > 3) return [whole];
  const tokens = parts.map((part) => identityWords(part));
  const looksLikeProduct = tokens.every(
    (words) =>
      (words.length >= 2 || words.some((w) => /\d/.test(w))) &&
      words.some((w) => /[a-z]/.test(w) && !UNIT_WORDS.has(w)),
  );
  const marks = tokens.map((words) => words.some((w) => /\d/.test(w)));
  // Sıkı kip (kullanıcı metni: küçük harf, büyük harf ipucu yok): HER parça rakamlı model işareti taşımalı.
  const hasModelMark = options.strict ? marks.every(Boolean) : marks.some(Boolean);
  return looksLikeProduct && hasModelMark ? parts : [whole];
}

/**
 * Fotograftan cikan kimligin DENETIM kaydi (karar 0357): guven duzeyi, bir model/urun adi okunup okunmadigi ve
 * birden cok urun okunduysa urun adlari (`exactQuery` ile ayni nitelikte metin; marka/gorunen yazi ayrica SAKLANMAZ).
 */
export interface ImageIdentityMeta {
  confidence: ImageIdentityConfidence;
  named: boolean;
  /** Fotografta birden cok urun okunduysa her urunun adi (en az 2, en cok `MAX_IDENTITY_TARGETS`). */
  targets?: string[];
}

/** `image_identity` -> urun adlari (yuksek guvende; her biri en az iki sozcuk). Birden cok urun ayri adlardir. */
export function identityTargetsOf(raw: unknown): string[] {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return [];
  const identity = raw as Record<string, unknown>;
  if (identity.confidence !== "high") return [];
  const name = clean(identity.model) ?? clean(identity.visible_text);
  if (name === null) return [];
  const brand = clean(identity.brand);
  const brandWords = brand === null ? [] : identityWords(brand);
  const targets: string[] = [];
  for (const part of splitProductNames(name)) {
    const have = new Set(identityWords(part));
    const query =
      brand !== null && !brandWords.every((word) => have.has(word)) ? `${brand} ${part}` : part;
    // Tek sozcuk ("Nike", "Classic") urunu belirlemez.
    if (identityWords(query).length >= 2) targets.push(query);
  }
  return targets.slice(0, MAX_IDENTITY_TARGETS);
}

export function imageIdentityMetaOf(raw: unknown): ImageIdentityMeta | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
  const identity = raw as Record<string, unknown>;
  const confidence = identity.confidence;
  if (confidence !== "high" && confidence !== "medium" && confidence !== "low") return undefined;
  const targets = identityTargetsOf(raw);
  return {
    confidence,
    named: (clean(identity.model) ?? clean(identity.visible_text)) !== null,
    ...(targets.length > 1 ? { targets } : {}),
  };
}

/** `image_identity` -> tam urun sorgusu (birden cok urunde ILK urun); guven dusukse ya da urun adi yoksa `undefined`. */
export function exactQueryOf(raw: unknown): string | undefined {
  return identityTargetsOf(raw)[0];
}

/** Baslik, tam urun sorgusunun tum sozcuklerini tasiyor mu? */
export function titleMatchesExact(title: string, exactQuery: string): boolean {
  const have = new Set(identityWords(title));
  const wanted = identityWords(exactQuery);
  return wanted.length > 0 && wanted.every((word) => have.has(word));
}

/**
 * Urunu taninan fotograf turunda "benzerleri" aramasi GENEL kalir: model marka ve modeli sorguya da
 * yazsa bunlar ayiklanir (dar sorgu bos asamalara dusup yavasliyordu; urun zaten `exactQuery` ile
 * aranir). Yalniz kullanicinin YAZDIGI marka ve renk sert filtre olur: fotograftan tahmin edilen renk,
 * basliginda renk yazmayan asil urunu elerdi; sorgu metninde kalip sirayi etkiler.
 */
export function relaxPhotoIntent<
  T extends { exactQuery?: string; query?: string; brand?: string; colors?: string[] },
>(patch: T, userText: string): T {
  if (patch.exactQuery === undefined) return patch;
  const written = foldTurkish(userText).toLowerCase();
  const typed = (value: string) => written.includes(foldTurkish(value).toLowerCase());
  const next: T = { ...patch };
  if (next.colors !== undefined) {
    const colors = next.colors.filter(typed);
    if (colors.length > 0) next.colors = colors;
    else delete next.colors;
  }
  if (next.brand !== undefined && !typed(next.brand)) delete next.brand;
  if (next.query !== undefined) {
    const identity = new Set(identityWords(patch.exactQuery));
    const generic = next.query
      .split(/\s+/)
      .filter((word) => !identityWords(word).some((part) => identity.has(part) && !typed(part)));
    // Sorgu yalniz kimlikten olusuyorsa dokunulmaz (bos sorgu aranmaz).
    if (generic.length > 0) next.query = generic.join(" ");
  }
  return next;
}

/** Kullanici acikca baska urun istiyor mu (karar 0356). */
const ALTERNATIVE_RE =
  /(?<![\p{L}\d])(?:benzer\p{L}*|alternatif\p{L}*|muadil\p{L}*|yerine|tarz\p{L}*|gibi)(?![\p{L}\d])/iu;
export const wantsAlternatives = (text: string): boolean => ALTERNATIVE_RE.test(text);

export interface ProductResearch {
  question: string;
  depth: "light" | "full";
  focus?: "alternatives" | "evidence";
  reference?: string;
  models?: string[];
  criteria?: string[];
  queries?: string[];
}

/**
 * Karar 0356: adi belli urun. Kullanici benzerini istediyse alternatifler, istemediyse urunun KENDISI
 * arastirilir ve ilanlari degerlendirilir.
 */
export function productResearch(subject: string, userText: string): ProductResearch {
  const written = userText.trim();
  const condition = written ? ` Kullanıcının isteği: ${written}` : "";
  return wantsAlternatives(written)
    ? {
        question: `${subject} benzeri alternatif modeller hangileri, farkları neler?${condition}`,
        depth: "full",
        focus: "alternatives",
        reference: subject,
      }
    : {
        question: `${subject} nasıl bir ürün, öne çıkan özellikleri ve dikkat edilecekler neler?${condition}`,
        depth: "light",
        focus: "evidence",
        reference: subject,
        models: [subject],
        criteria: ["öne çıkan özellikler", "kullanıcı deneyimi"],
        queries: [`${subject} özellikleri`, `${subject} inceleme`],
      };
}

/**
 * Karar 0354/0356: urun secilebilen fotografli arama turu arastirilir. Arastirmaya gorsel GITMEZ;
 * yalniz modelin cikardigi urun metni ve kullanicinin yazdigi kosul gider. Urun metni yoksa `null`.
 */
export function photoResearch(
  intent: { exactQuery?: string; query?: string },
  userText: string,
): ProductResearch | null {
  const exact = intent.exactQuery?.trim();
  if (exact) return productResearch(exact, userText);
  const subject = intent.query?.trim();
  if (!subject) return null;
  const written = userText.trim();
  const condition = written ? ` Kullanıcının isteği: ${written}` : "";
  return {
    question: `${subject} için öne çıkan modeller hangileri, nelere bakılmalı?${condition}`,
    depth: "full",
  };
}

/** Baslikta sorgu sozcuklerinden (renk, tur) daha cok tasiyan once; esitlikte eski sira. */
export function orderByQueryWords<T extends { title: string }>(
  items: readonly T[],
  query: string,
): T[] {
  const wanted = identityWords(query);
  const hits = (title: string) => {
    const have = new Set(identityWords(title));
    return wanted.filter((word) => have.has(word)).length;
  };
  return [...items].sort((a, b) => hits(b.title) - hits(a.title));
}
