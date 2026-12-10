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
    "anlat yaz model modeli modelleri modelin modelinin"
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
export const isNameWord = (word: string): boolean =>
  NAME_WORD.test(word) && !VARIANT_WORDS.has(word) && !UNIT.has(word);

/**
 * Kendi adı olmayan seçeneğe ürün ailesi: kaynağın modelden önceki sözcükleri ("macbook air"). Seçenek
 * sürüm ekiyle başlıyorsa ("pro m4") ailenin sürüm eki alınmaz.
 */
export function withFamily(option: string[], source: readonly string[]): string[] {
  if (option.some(isNameWord)) return option;
  const at = source.findIndex(hasModel);
  const family = (at < 0 ? source : source.slice(0, at)).filter((w) => /^\p{L}{2,}$/u.test(w));
  if (VARIANT_WORDS.has(option[0] ?? "")) {
    while (VARIANT_WORDS.has(family.at(-1) ?? "")) family.pop();
  }
  return [...family.filter((w) => !option.includes(w)), ...option];
}

/** Mesaj sözcükleri; ayrılma eki ("S24'ten") ayraç, diğer kesme ekleri ("S25'i") atılır. */
function wordsOf(message: string): string[] {
  return message
    .toLocaleLowerCase("tr-TR")
    .replace(/(?<![\p{L}\d])vs\./gu, "vs")
    .replace(/\d[\d.,]*\s*(?:bin\s*)?(?:tl|₺)/gu, " ")
    .replace(/['’](?:d[ae]n|t[ae]n)(?![\p{L}])/gu, " ~ ")
    .replace(/['’]\p{L}+/gu, "")
    .replace(/(?<![\p{L}])ya da(?![\p{L}])/gu, "veya")
    .replace(/(?<![\p{L}])fark\p{L}*\s+(?:et|ed|yapm)\p{L}*/gu, " ")
    .replace(/(?<![\p{L}])(fark\p{L}*)\s+(?:var|yok)(?![\p{L}])/gu, "$1")
    .replace(/[?!]+|\.(?=\s|$)/g, " ")
    .replace(/,(?=\s|$)/g, " , ")
    .split(/\s+/)
    .filter(Boolean);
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

/** Tek parçada iki ayrı model ("iphone 15 16"): ikinci modelden bölünür. Ölçüler model sayılmaz. */
function splitModels(segment: string[]): string[][] {
  const models = segment.flatMap((w, i) =>
    hasModel(w) && !SPEC.test(w) && !UNIT.has(segment[i + 1] ?? "") ? [i] : [],
  );
  if (new Set(models.map((i) => segment[i])).size < 2) return [segment];
  const cuts = [0, ...models.slice(1), segment.length];
  return cuts.slice(0, -1).map((from, i) => segment.slice(from, cuts[i + 1]));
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
  if (segments.length === 1) segments = splitModels(segments[0] as string[]);
  segments = segments.map(trimToModel);
  // Ortak ad: kendi adı olmayan seçenek ("m5", "0,89 l") ilk seçeneğin ad sözcüklerini alır.
  segments = segments.map((s, i) => (i > 0 ? withFamily(s, segments[0] ?? []) : s));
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
