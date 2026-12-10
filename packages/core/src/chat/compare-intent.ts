/**
 * Karşılaştırma niyeti (karar 0272; saf: DB/ağ/model yok). Tek sorumluluk: bir MESAJDAN karşılaştırma
 * isteğini ve adlandırılan seçenekleri çıkarmak. Sohbet bağlamı `compare-context.ts`, arama
 * `compare-routing.ts` içindedir.
 *
 * Cümle kalıbı başına kural yerine üç parça: (1) niyet sinyali, (2) seçenekleri ayıran sözcükler,
 * (3) model kimliği (rakam taşıyan sözcük) çevresinde seçenek kurma. Sinyal yoksa "ve/ile/veya" tek başına
 * karşılaştırma değildir ("S24 veya S25 kılıfı arıyorum").
 */
import { VARIANT_WORDS } from "../search/query-shape.ts";
import { queryWantsAccessoryNoun } from "./compare-fit-guard.ts";

const PARTICLE = new Set(["mı", "mi", "mu", "mü"]);
const SEPARATOR = new Set(["ve", "ile", "vs", "versus", "veya", "yoksa", "yerine", ",", "~"]);
/** Ad ya da fark: `fark`, `farkı`, `farkları` — "farklı" ve "fark etmez" değil. */
const DIFFERENCE =
  /^(?:fark(?:[ıi]|lar|lar[ıi]\p{L}*|[ıi]n[ıi]?\p{L}*)?|kar[sş][ıi]la[sş]t[ıi]r\p{L}*|k[ıi]yas\p{L}*)$/u;
const WHICH = /^hangi(?:si|leri)\p{L}*$/u;
const WORTH = /^de[ğg](?:er|ir|mez)$/u;
const SWITCH = /^ge[çc](?:mek|meye|mem|ilir|sem|eyim|meli\p{L}*)$/u;
/** Seçeneğin parçası olmayan sözcükler. */
const FILLER = new Set(
  (
    "peki sence sizce bence acaba bana merhaba selam lütfen ne nedir neler nelerdir arasında arasındaki " +
    "daha iyi iyisi mantıklı uygun değer değir değmez alınır alınmalı almalı almalıyım alayım alsam almak " +
    "almaya olsun tercih edilir etmeliyim göre bir yani yap yapar yapabilir misin mısın göster söyle açıkla " +
    "anlat yaz model modeli modelleri modelin modelinin " +
    "altı altında üstü üstünde üzeri civarı civarında kadar bütçe bütçem sıfır yenilenmiş outlet teşhir"
  ).split(" "),
);
/** Seçenek adı olamayacak sözcükler: varlık/onay soruları ve önceki sonuçlara atıf. */
const NON_OPTION = new Set(
  (
    "var yok olur olmaz mevcut değil evet hayır bu şu o bunlar bunlardan bunların şunlar onlar ilk ikinci " +
    "üçüncü birinci ikisi ikisini ikisinin hepsi hepsini hangi kaç neden nasıl"
  ).split(" "),
);
const UNIT = new Set("gb tb mb ml cl l lt kg gr cm mm inç inch w watt mah hz".split(" "));
const SPEC = /^\d+(?:[.,]\d+)?(?:gb|tb|mb|ml|cl|lt|l|kg|gr|cm|mm|w|mah|hz)$/u;
const NAME_WORD = /^\p{L}{3,}$/u;

export const hasModel = (option: string): boolean => /\d/u.test(option);
/** Model kimliğinin harf öneki: s24 → "s", m4 → "m", 15 → "". */
const modelPrefix = (words: readonly string[]): string | null =>
  words.find((w) => hasModel(w) && !SPEC.test(w))?.match(/^\p{L}*/u)?.[0] ?? null;

/** Mesajda açıkça istenen ürün durumu; belirtilmemişse `null`. */
export function askedCondition(message: string): "new" | "used" | null {
  const text = message.toLocaleLowerCase("tr-TR");
  if (/(?<![\p{L}])(?:yenilenmiş|outlet|teşhir)|(?:ikinci|2\.)\s*el(?![\p{L}])/u.test(text)) {
    return "used";
  }
  return /(?<![\p{L}])sıfır(?![\p{L}])/u.test(text) ? "new" : null;
}
export const isNameWord = (word: string): boolean =>
  NAME_WORD.test(word) && !VARIANT_WORDS.has(word) && !UNIT.has(word);

/**
 * Kendi adı olmayan seçeneğe ürün ailesi: kaynağın modelden önceki sözcükleri ("macbook air"). Seçenek
 * sürüm ekiyle başlıyorsa ("pro m4") ailenin sürüm eki alınmaz.
 */
export function withFamily(option: string[], source: readonly string[]): string[] {
  if (option.some(isNameWord)) return option;
  // Başka seriden modele aile taşınmaz ("iphone 15 mi s25 mi" → "iphone s25" olmaz).
  const [own, theirs] = [modelPrefix(option), modelPrefix(source)];
  if (own !== null && theirs !== null && own !== theirs) return option;
  const at = source.findIndex(hasModel);
  const family = (at < 0 ? source : source.slice(0, at)).filter((w) => /^\p{L}{2,}$/u.test(w));
  if (VARIANT_WORDS.has(option[0] ?? "")) {
    while (VARIANT_WORDS.has(family.at(-1) ?? "")) family.pop();
  }
  return [...family.filter((w) => !option.includes(w)), ...option];
}

/** Mesaj sözcükleri; ayrılma eki ("S24'ten") ayraç, diğer kesme ekleri ("S25'i") atılır. */
function wordsOf(message: string): string[] {
  return (
    message
      .toLocaleLowerCase("tr-TR")
      .replace(/(?<![\p{L}\d])vs\./gu, "vs")
      // Bütçe ifadeleri niyetin fiyat alanındadır, seçenek değildir.
      .replace(/(?<![\p{L}\d])\d[\d.,]*\s*(?:(?:bin|k)\s*)?(?:tl|₺|lira)\p{L}*/gu, " ")
      .replace(/(?<![\p{L}\d])\d[\d.,]*\s*bin\p{L}*/gu, " ")
      .replace(/(?<![\p{L}\d])\d[\d.,]*(?=\s+(?:altı|altında|üstü|üzeri|civarı))/gu, " ")
      .replace(/(?:ikinci|2\.)\s*el(?![\p{L}])/gu, " ")
      .replace(/['’](?:d[ae]n|t[ae]n)(?![\p{L}])/gu, " ~ ")
      .replace(/['’]\p{L}+/gu, "")
      .replace(/(?<![\p{L}])ya da(?![\p{L}])/gu, "veya")
      .replace(/(?<![\p{L}])fark\p{L}*\s+(?:et|ed|yapm)\p{L}*/gu, " ")
      .replace(/(?<![\p{L}])(fark\p{L}*)\s+(?:var|yok)(?![\p{L}])/gu, "$1")
      .replace(/[?!]+|\.(?=\s|$)/g, " ")
      .replace(/,(?=\s|$)/g, " , ")
      .split(/\s+/)
      .filter(Boolean)
  );
}

/** Model kimliği çevresindeki parça: önceki ad sözcükleri + model + sürüm eki/ölçü/aksesuar adı. */
function trimToModel(segment: string[]): string[] {
  const at = segment.findIndex(hasModel);
  if (at < 0) return segment;
  const out = segment.slice(0, at + 1);
  for (let i = at + 1; i < segment.length; i++) {
    const word = segment[i] as string;
    const next = segment[i + 1];
    const keeps =
      VARIANT_WORDS.has(word) ||
      UNIT.has(word) ||
      SPEC.test(word) ||
      (/^\d/u.test(word) && next !== undefined && UNIT.has(next)) ||
      queryWantsAccessoryNoun(word);
    if (keeps) out.push(word);
  }
  return out;
}

/** Tek parçada iki ayrı model ("iphone 15 16"): ikinci modelden bölünür. */
function splitModels(segment: string[]): string[][] {
  const models = segment.flatMap((w, i) => (hasModel(w) ? [i] : []));
  if (new Set(models.map((i) => segment[i])).size < 2) return [segment];
  const cuts = [0, ...models.slice(1), segment.length];
  return cuts.slice(0, -1).map((from, i) => segment.slice(from, cuts[i + 1]));
}

/** Ölçü/kapasite ("256 gb", "1,18 l") modelden ayrılır: seçenek koşuludur. */
function takeSpecs(segment: string[]): { words: string[]; specs: string[] } {
  const words: string[] = [];
  const specs: string[] = [];
  for (let i = 0; i < segment.length; i++) {
    const word = segment[i] as string;
    if (SPEC.test(word)) specs.push(word);
    else if (/^\d+(?:[.,]\d+)?$/u.test(word) && UNIT.has(segment[i + 1] ?? "")) {
      specs.push(`${word} ${segment[++i]}`);
    } else words.push(word);
  }
  return { words, specs };
}

/** Sinyalden bağımsız seçenek kurma (bağlam çözümü de kullanır). Geçersizse boş liste. */
export function parseSegments(message: string): string[] {
  const words = wordsOf(message);
  let segments: string[][] = [[]];
  let particles = 0;
  let afterParticle = false;
  for (const word of words) {
    if (PARTICLE.has(word) || SEPARATOR.has(word)) {
      afterParticle = PARTICLE.has(word);
      if (afterParticle) particles++;
      segments.push([]);
    } else if (!FILLER.has(word) && !DIFFERENCE.test(word) && !WHICH.test(word)) {
      if (!SWITCH.test(word)) segments.at(-1)?.push(word);
    }
  }
  // "A mi B mi ORTAK": son soru ekinden sonra kalan sözcükler her seçeneğin ortak sonekidir.
  const last = segments.at(-1) ?? [];
  const lastIsSuffix = particles >= 2 && afterParticle;
  segments = segments.filter((s) => s.length > 0);
  if (lastIsSuffix && last.length > 0 && segments.length > 2 && !last.some(hasModel)) {
    segments = segments.slice(0, -1).map((s) => [...s, ...last]);
  }
  let parts = segments.map(takeSpecs);
  if (parts.length === 1) {
    const [only] = parts as [{ words: string[]; specs: string[] }];
    parts = splitModels(only.words).map((w) => ({ words: w, specs: only.specs }));
  }
  const first = trimToModel(parts[0]?.words ?? []);
  // Tek ölçü yazıldıysa hepsinin koşuludur; seçenekler farklı ölçüdeyse her biri kendisininkini tutar.
  const specSets = new Set(parts.map((p) => p.specs.join(" ")).filter(Boolean));
  const shared = specSets.size === 1 ? [...specSets] : null;
  segments = parts.map(({ words: own, specs }, i) => {
    const base = i === 0 ? first : own.length === 0 ? first : withFamily(trimToModel(own), first);
    return [...base, ...(shared ?? specs)];
  });
  // Ortak aksesuar adı: "S24 ve S25 kılıfı" iki kılıftır.
  const noun = segments.flat().find((w) => queryWantsAccessoryNoun(w));
  if (noun) segments = segments.map((s) => (s.includes(noun) ? s : [...s, noun]));
  const options = [...new Set(segments.map((s) => s.join(" ")))];
  const usable = options.every((option) => {
    const parts = option.split(" ");
    return parts.length <= 6 && !parts.some((w) => NON_OPTION.has(w) || /[ıiuü]yor/u.test(w));
  });
  return usable && options.length <= 3 ? options : [];
}

/**
 * Mesaj bir karşılaştırma isteğiyse seçenekler: 2–3 tane, ya da eşi bağlamdan gelecek TEK model
 * ("Peki S25 ile farkı ne?"). Değilse `null`.
 */
export function parseComparison(message: string): string[] | null {
  const words = wordsOf(message);
  const particles = words.filter((w) => PARTICLE.has(w)).length;
  const explicit = words.some((w) => DIFFERENCE.test(w) || w === "vs" || w === "versus");
  const which =
    words.some((w) => WHICH.test(w)) && words.some((w) => SEPARATOR.has(w) || PARTICLE.has(w));
  // Seçim ya da geçiş sorusu yalnız tek cümlede sayılır.
  const oneSentence = !/[?!.]\s+\S/.test(message.replace(/vs\./giu, "vs").trim());
  const switching =
    particles >= 1 && words.some((w) => w === "yerine" || WORTH.test(w) || SWITCH.test(w));
  const choice = oneSentence && (particles >= 2 || switching);
  if (!explicit && !which && !choice) return null;
  const options = parseSegments(message);
  if (options.length >= 2) return options;
  const single = options[0];
  // Tek modelle eş ancak fark sorusunda ya da açık geçişte aranır ("almaya değer mi" tek başına değil).
  const moving = switching && words.some((w) => w === "yerine" || SWITCH.test(w));
  return single && hasModel(single) && (explicit || moving) ? [single] : null;
}
