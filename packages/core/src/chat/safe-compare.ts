/**
 * Güvenli ürün karşılaştırması (karar 0268; saf: DB/ağ/MODEL yok). Yalnız `CHAT_COMPARE_SAFE=on` iken (varsayılan
 * KAPALI) ve kullanıcının mesajı bir karşılaştırma isteğiyse, gösterilen sonuçlardan üretilir.
 *
 * Kapsam (yalnız doğrulanabilir): kullanıcının adlandırdığı seçeneklerle eşleşen gerçek ürünler (`productId` şart),
 * SUNUCUDA hesaplanan fiyat farkı, başlıkta görünen rakamlı belirteç farkları ve bilinmeyenler. Serbest model metni,
 * satıcı iddiası ve "en iyi ürün" ilanı YOKTUR. Belirsiz kimlik (seçenek eşleşmiyor, birden çok marka, aynı ürün)
 * -> karşılaştırma GÖSTERİLMEZ.
 */

import { VARIANT_WORDS } from "../search/query-shape.ts";
import {
  type AnswerEvidence,
  type AnswerParagraph,
  type FactSourceItem,
  RESULT_FACT_LIMIT,
} from "./answer.ts";
import {
  fitGuard,
  normalize,
  queryWantsAccessoryNoun,
  titleTokenSet,
  tokens,
} from "./compare-fit-guard.ts";

export const SAFE_COMPARE_FLAG = "CHAT_COMPARE_SAFE";
/** Varsayılan KAPALI: yalnız tam olarak "on". */
export function isSafeCompareEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env[SAFE_COMPARE_FLAG]?.trim() === "on";
}

export type CompareSourceItem = FactSourceItem & {
  productId?: number | string | null;
  categoryPath?: string | null;
};

const QUESTION_RE =
  /(?<![\p{L}\d])(?:hangisi\p{L}*|fark\p{L}*|kar[sş][ıi]la[sş]t[ıi]r\p{L}*)(?![\p{L}\d])/u;
const MARKER = new Set(["mı", "mi", "mu", "mü", "ile", "vs", "veya"]);
const CUT_RE =
  /(?<![\p{L}\d])(?:hangisi\p{L}*|fark\p{L}*|kar[sş][ıi]la[sş]t[ıi]r\p{L}*|aras[ıi]nda\p{L}*|nedir|almal[ıi]y[ıi]m|alay[ıi]m|alsam|olsun|tercih|sence|sizce|daha)(?![\p{L}\d])/u;

const PARTICLE = new Set(["mı", "mi", "mu", "mü"]);
/** Cümle başı dolgu sözcükleri; seçeneğin parçası değildir. */
const LEAD_RE = /^(?:(?:merhaba|selam|peki|sence|sizce|bence|acaba|bana)[\s,]+)+/u;
/** Seçenek adı olamayacak sözcükler: varlık/onay soruları ve önceki sonuçlara atıf. */
const NON_OPTION = new Set(
  "var yok olur olmaz mevcut değil evet hayır bu şu o bunlar bunlardan şunlar onlar ilk ikinci üçüncü birinci hangi kaç ne neden nasıl".split(
    " ",
  ),
);

/** Seçenekler ürün adı olarak aranabilir mi (soru cümlesi parçası ya da atıf değil). */
export function areProductOptions(options: readonly string[]): boolean {
  return (
    options.length >= 2 &&
    options.every((option) => {
      const words = option.split(" ");
      return words.length <= 6 && !words.some((w) => NON_OPTION.has(w) || /[ıiuü]yor/u.test(w));
    })
  );
}

/**
 * İki biçim: (1) soru sözcüğü + ayrım işareti ("A ile B arasındaki fark"); (2) soru sözcüğü olmadan
 * seçimli soru: en az iki soru eki ("A mı B mi?") ya da "vs", tek cümlede ve ürün adı gibi seçeneklerle.
 */
export function isComparisonQuery(query: string): boolean {
  const q = query
    .toLocaleLowerCase("tr-TR")
    .replace(/(?<![\p{L}\d])vs\./gu, "vs")
    .trim();
  const words = q.replace(/[?!.,]+(?=\s|$)/g, " ").split(/\s+/);
  if (QUESTION_RE.test(q) && words.some((w) => MARKER.has(w))) return true;
  if (words.filter((w) => PARTICLE.has(w)).length < 2 && !words.includes("vs")) return false;
  if (/[?!.]\s+\S/.test(q)) return false; // iki ayrı soru, tek seçim değil
  return areProductOptions(parseOptions(q));
}

/** Kullanıcı seçeneklerini ayrıştırır ("m3 mü m4 mü" -> macbook air m3 / macbook air m4; sondaki ortak sözcük her seçeneğe eklenir). */
export function parseOptions(query: string): string[] {
  let q = query
    .toLocaleLowerCase("tr-TR")
    .replace(/(?<![\p{L}\d])vs\./gu, "vs")
    .replace(/[?!]+|[.,](?=\s|$)/g, " ")
    .trim()
    .replace(LEAD_RE, "");
  const cut = q.search(CUT_RE);
  if (cut >= 0) q = q.slice(0, cut).trim();
  const pieces: string[][] = [];
  let cur: string[] = [];
  let markers = 0;
  for (const w of q.split(/\s+/).filter(Boolean)) {
    if (MARKER.has(w)) {
      markers++;
      if (cur.length) pieces.push(cur);
      cur = [];
    } else cur.push(w);
  }
  let options: string[][];
  if (markers === 0) return [];
  if (cur.length === 0)
    options = pieces; // "A mi B mi": son işaret ikinci seçeneği kapatır
  else if (markers >= 2)
    options = pieces.map((p) => [...p, ...cur]); // "A mi B mi ORTAK": ortak sonek
  else options = [...pieces, cur];
  if (options.length < 2 || options.length > 3) return [];
  // Bağlam mirası: ilk seçeneğin harfli sözcükleri, kendi harfli sözcüğü olmayan seçeneğe eklenir ("m4", "0,89 l").
  const alpha = (w: string) => /^\p{L}{3,}$/u.test(w);
  const base = (options[0] as string[]).filter(alpha);
  return options.map((o, i) => (i > 0 && !o.some(alpha) ? [...base, ...o] : o).join(" "));
}

const OPT_STOP = new Set(["ve", "bir", "icin", "daha", "en", "ile"]);
const bareUnit = (t: string, set: Set<string>): boolean =>
  /^\d+(?:\.\d+)?(?:gb|tb|mb)$/.test(t) && set.has(t.replace(/[a-z]+$/, ""));

/**
 * Komşu HARFLİ belirteçlerin birleşimi ("air"+"fryer" -> "airfryer"): yazım ayrımını (bitişik/ayrık) genel olarak
 * giderir; sözlük ya da kategoriye özel yama değildir. Rakamlı belirteçler (m3, 512gb, 1.18l) ASLA birleştirilmez.
 */
const isAlpha = (t: string): boolean => /^[a-z]{2,}$/.test(t);
function joinedPairs(ts: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (let k = 0; k + 1 < ts.length; k++) {
    const a = ts[k] as string;
    const b = ts[k + 1] as string;
    if (isAlpha(a) && isAlpha(b) && a.length + b.length >= 6) out.add(a + b);
  }
  return out;
}

/** Seçenek metninin TÜM belirteçleri başlıkta bulunmalı (rakamlı belirteçler birebir; 1,18 L ≠ 0,89 L). */
export function matchesOption(optionText: string, title: string): boolean {
  const tSet = titleTokenSet(title);
  const tTokens = tokens(title);
  const joined = joinedPairs(tTokens);
  const o = tokens(optionText).filter((t) => !OPT_STOP.has(t) && t.length >= 1);
  if (o.length === 0) return false;
  const one = (t: string): boolean => {
    if (/\d/.test(t)) return tSet.has(t) || tTokens.includes(t) || bareUnit(t, tSet);
    if (t.length < 2) return tTokens.includes(t); // tek harf ("series s") yalniz birebir
    return (
      joined.has(t) ||
      tTokens.some(
        (x) =>
          x === t || (Math.min(x.length, t.length) >= 4 && (x.startsWith(t) || t.startsWith(x))),
      )
    );
  };
  for (let k = 0; k < o.length; k++) {
    const t = o[k] as string;
    if (one(t)) continue;
    const next = o[k + 1];
    if (
      next !== undefined &&
      isAlpha(t) &&
      isAlpha(next) &&
      (joined.has(t + next) || tTokens.includes(t + next))
    ) {
      k++; // "air fryer" (sorgu) -> "airfryer" (baslik)
      continue;
    }
    return false;
  }
  return true;
}

const SPEC_RE =
  /\d+(?:[.,]\d+)?\s?(?:gb|tb|ml|mah|hz|inç|inch|cm|mm|kg|lt|watt|w|l)(?![\p{L}\d])|(?<![\p{L}\d])[A-Za-zÇĞİÖŞÜçğıöşü]{1,3}\d{1,4}[A-Za-z]{0,3}(?![\p{L}\d])/giu;
const specKey = (t: string): string => normalize(t).replace(/\s+/g, "");
export function specTokens(title: string): { key: string; text: string }[] {
  const seen = new Set<string>();
  const out: { key: string; text: string }[] = [];
  for (const m of title.match(SPEC_RE) ?? []) {
    const key = specKey(m);
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ key, text: m.trim() });
    }
  }
  return out;
}

/** "X 15 uyumlu / için ...": model, ürünün kendisi değil uyumluluk hedefidir (aksesuar). */
function isCompatTarget(option: string, title: string): boolean {
  const model = tokens(option).filter((t) => /\d/.test(t));
  if (model.length === 0 || queryWantsAccessoryNoun(option)) return false;
  const t = tokens(title);
  const last = Math.max(...model.map((m) => t.indexOf(m)));
  return last >= 0 && t.slice(last + 1, last + 4).some((w) => w === "uyumlu" || w === "icin");
}

/** Yalın model sayısı başlıkta AYNEN olmalı: "16", "16e" ya da "16gb" değildir ("iPhone16", '13"' sayılır). */
function hasBareNumbers(option: string, title: string): boolean {
  const t = tokens(title);
  return tokens(option)
    .filter((n) => /^\d+$/.test(n))
    .every((n) => t.some((x) => x === `${n}inc` || x.replace(/^[a-z]+/, "") === n));
}

/** Başlık bu seçeneğin kendisi mi: tüm belirteçler var, aksesuar ya da uyumluluk hedefi değil. */
export function isOptionProduct(option: string, title: string): boolean {
  return (
    matchesOption(option, title) &&
    hasBareNumbers(option, title) &&
    !fitGuard(option, { title }) &&
    !isCompatTarget(option, title)
  );
}

/** En ucuz eşleşme başka bir ürün türü olmasın: sıralamanın ilk eşleşmesinin kategorisinde kalınır. */
export function sameKindAsFirst<T>(
  matched: readonly T[],
  categoryOf: (entry: T) => string | null | undefined,
): T[] {
  const first = matched[0];
  const category = first === undefined ? null : categoryOf(first);
  return category ? matched.filter((entry) => categoryOf(entry) === category) : [...matched];
}

/** Başlıkta yazan ürün durumu (katlanmış metinde); kategoriden ve markadan bağımsız. */
const CONDITIONS: readonly (readonly [string, RegExp])[] = [
  ["Yenilenmiş", /\b(?:yenilenmis|refurbished|renewed|[abc] kalite)\b/],
  ["İkinci el", /\b(?:ikinci el|2\.? ?el|kullanilmis)\b/],
  ["Teşhir", /\bteshir\b/],
  ["Açık kutu", /\b(?:acik kutu|open box|kutusu (?:acik|acilmis|hasarli))\b/],
  ["Outlet", /\boutlet\b/],
];

/** `null`: başlık bir durum belirtmiyor (sıfır olduğu anlamına GELMEZ). */
export function titleCondition(title: string): string | null {
  const text = normalize(title);
  const found = CONDITIONS.filter(([, pattern]) => pattern.test(text)).map(([label]) => label);
  return found.length > 0 ? found.join(", ") : null;
}

/** Modelin hemen ardından gelen, istenmemiş sürüm eki ("S24 FE", "16 Pro"). */
function isOtherVariant(option: string, title: string): boolean {
  const asked = tokens(option);
  const model = asked.filter((t) => /\d/.test(t)).at(-1);
  if (!model) return false;
  const t = tokens(title);
  const next = t[t.indexOf(model) + 1];
  return (
    t.includes(model) && next !== undefined && VARIANT_WORDS.has(next) && !asked.includes(next)
  );
}

const fmt = (n: number): string => n.toLocaleString("tr-TR");
const cap = (s: string): string =>
  s ? (s[0] === "i" ? "I" : (s[0] as string).toLocaleUpperCase("tr-TR")) + s.slice(1) : s;

export type SafeCompareFailure =
  | "not_comparison"
  | "options_unparsed"
  | "option_unmatched"
  | "ambiguous_brand"
  | "same_product"
  | "no_evidence";
export type SafeCompareResult =
  | {
      ok: true;
      paragraphs: AnswerParagraph[];
      /** Görsel karşılaştırmanın kapsam notları (fiyat ve değerler tabloda; tekrar edilmez). */
      notes: string[];
      products: { productId: number | string; ref: string; label: string; variants: number }[];
    }
  | { ok: false; reason: SafeCompareFailure };

export function buildSafeComparison(
  query: string,
  items: readonly CompareSourceItem[],
  /** Aramanın kullandığı seçenekler (ortak aile eklenmiş); verilmezse mesajdan ayrıştırılır. */
  searched?: readonly string[],
): SafeCompareResult {
  if (!isComparisonQuery(query)) return { ok: false, reason: "not_comparison" };
  const options = searched ?? parseOptions(query);
  if (options.length < 2) return { ok: false, reason: "options_unparsed" };
  const pool = items.slice(0, RESULT_FACT_LIMIT).map((it, index) => ({ it, index }));
  const reps: {
    index: number;
    it: CompareSourceItem;
    label: string;
    opt: string;
    variants: number;
  }[] = [];
  let skippedCondition = false;
  for (const opt of options) {
    const matched = pool.filter(
      // gerçek ürün kimliği şart
      ({ it }) =>
        it.productId !== undefined && it.productId !== null && isOptionProduct(opt, it.title),
    );
    const kind = sameKindAsFirst(matched, (c) => c.it.categoryPath);
    const base = kind.filter((c) => !isOtherVariant(opt, c.it.title));
    const variantFree = base.length > 0 ? base : kind;
    // Outlet/yenilenmiş en ucuz olduğu için öne çıkmasın: durum yazmayan eşleşme varsa o seçilir.
    const unmarked = variantFree.filter((c) => titleCondition(c.it.title) === null);
    const cands = unmarked.length > 0 ? unmarked : variantFree;
    if (cands.length < variantFree.length) skippedCondition = true;
    if (cands.length === 0) return { ok: false, reason: "option_unmatched" };
    const brands = new Set(
      cands.map((c) => c.it.brandName?.trim().toLocaleLowerCase("tr-TR")).filter(Boolean),
    );
    if (brands.size > 1) return { ok: false, reason: "ambiguous_brand" };
    const priced = cands.filter((c) => c.it.minPrice !== null && c.it.minPrice > 0);
    const best = (priced.length ? priced : cands).reduce((a, b) =>
      (b.it.minPrice ?? Number.POSITIVE_INFINITY) < (a.it.minPrice ?? Number.POSITIVE_INFINITY)
        ? b
        : a,
    );
    reps.push({ index: best.index, it: best.it, label: cap(opt), opt, variants: cands.length });
  }
  if (new Set(reps.map((r) => String(r.it.productId))).size < reps.length)
    return { ok: false, reason: "same_product" };

  const paragraphs: AnswerParagraph[] = [];
  const priced = reps
    .filter((r) => r.it.minPrice !== null && r.it.minPrice > 0)
    .map((r) => ({ ...r, tl: Math.round((r.it.minPrice as number) / 100) }))
    .sort((a, b) => a.tl - b.tl);
  if (priced.length >= 2) {
    const lo = priced[0] as (typeof priced)[number];
    const hi = priced[priced.length - 1] as (typeof priced)[number];
    const approx = priced.some((p) => p.it.foreignPrice) ? " (yaklaşık)" : "";
    const list = priced.map((p) => `${p.label} ${fmt(p.tl)} TL${approx}`).join(", ");
    const scope = `incelenen ${pool.length} sonuç içinde`;
    // Varyant/kapasite farkları gizlenmez: seçenek birden çok ürüne denk geliyorsa sayıları ve esasın ne olduğu açık yazılır.
    const multi = reps.some((r) => r.variants > 1)
      ? ` Seçenekler için listede ${reps.map((r) => `${r.label}: ${r.variants}`).join(", ")} ürün/varyant bulundu; fiyatlar her seçeneğin en düşük fiyatlı ürününe aittir.`
      : "";
    const foreign = approx
      ? " Yurt dışı mağaza fiyatları kurla çevrilmiş yaklaşık tutarlardır."
      : "";
    const pctOf = Math.round(((hi.tl - lo.tl) / hi.tl) * 100);
    const text =
      hi.tl === lo.tl
        ? `${list}; seçeneklerin fiyatı aynı (${scope}).${multi}${foreign}`
        : `${list}. Fiyat önceliğiniz varsa ${scope} en düşük fiyatlı seçenek ${lo.label}; en yüksek fiyatlı ${hi.label} ile arasındaki fark ${fmt(hi.tl - lo.tl)} TL (en yüksek fiyata göre %${pctOf}).${multi}${foreign}`;
    const evidence: AnswerEvidence[] = priced.map((p) => ({
      item: `p${p.index + 1}`,
      field: "price",
      quote: String(p.tl),
    }));
    paragraphs.push({ text, evidence });
  }
  // Kullanicinin kendi yazdigi belirtecler (m3, ew308, 1,18 l) "fark" olarak tekrarlanmaz.
  const specs = reps.map((r) => {
    const own = new Set(tokens(r.opt));
    return specTokens(r.it.title).filter((t) => !own.has(t.key));
  });
  const unique = specs.map((s, i) => {
    const others = new Set(specs.filter((_, j) => j !== i).flatMap((o) => o.map((t) => t.key)));
    return s.filter((t) => !others.has(t.key)).slice(0, 3);
  });
  if (unique.some((u) => u.length > 0)) {
    const parts = reps
      .map((r, i) =>
        unique[i]?.length ? `${r.label}: ${unique[i]?.map((t) => t.text).join(", ")}` : null,
      )
      .filter(Boolean);
    const evidence: AnswerEvidence[] = reps.flatMap((r, i) =>
      (unique[i] ?? []).map((t) => ({
        item: `p${r.index + 1}`,
        field: "title" as const,
        quote: t.text,
      })),
    );
    paragraphs.push({
      text: `Başlıklarda farklı görünen değerler: ${parts.join("; ")}. Bu değerlerin neyi ifade ettiği başlıktan kesin olarak anlaşılamıyor.`,
      evidence,
    });
  }
  if (paragraphs.length === 0) return { ok: false, reason: "no_evidence" };
  // Sabit "kapsam" notu: ürün iddiası içermez, kanıt gerektirmez.
  paragraphs.push({
    text: "Bu karşılaştırma yalnızca ürün başlığı ve fiyat bilgisine dayanır; başlıklarda yer almayan özellikler değerlendirilmedi.",
    evidence: [],
  });
  return {
    ok: true,
    paragraphs,
    notes: [
      ...(skippedCondition
        ? [
            "Başlığında outlet, yenilenmiş ya da benzeri bir durum yazan ürünler, aynı seçenekte başka eşleşme olduğu için karşılaştırmaya alınmadı.",
          ]
        : []),
      ...(reps.some((r) => r.variants > 1)
        ? [
            `Seçenekler için listede ${reps.map((r) => `${r.label}: ${r.variants}`).join(", ")} ürün/varyant bulundu; her seçeneğin en düşük fiyatlı ürünü gösteriliyor.`,
          ]
        : []),
      `İncelenen ${pool.length} sonuç içinde, yalnızca ürün başlığı ve fiyat bilgisine göre; başlıklarda yer almayan özellikler değerlendirilmedi.`,
    ],
    products: reps.map((r) => ({
      productId: r.it.productId as number | string,
      ref: `p${r.index + 1}`,
      label: r.label,
      variants: r.variants,
    })),
  };
}

/** Sayfa çizilirken (senkron, G/Ç yok): bayrak kapalı, istek karşılaştırma değil ya da kanıt yetersizse `null`. */
export function planSafeComparison(
  userQuery: string | null | undefined,
  items: readonly CompareSourceItem[],
  env: Readonly<Record<string, string | undefined>> = process.env,
  searched?: readonly string[] | null,
): Extract<SafeCompareResult, { ok: true }> | null {
  if (!isSafeCompareEnabled(env) || !userQuery || !isComparisonQuery(userQuery)) return null;
  const built = buildSafeComparison(userQuery, items, searched ?? undefined);
  return built.ok ? built : null;
}
