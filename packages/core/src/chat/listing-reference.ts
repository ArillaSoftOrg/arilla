/**
 * "Bunun ikinci el ilanları" gibi bağlamsal isteklerde aranacak ürünü sohbetten çözer. SAF: model, DB, ağ yok.
 *
 * Gösterme sözcüğü ("bunun", "onun", "ikincisinin") hiçbir zaman arama sorgusuna girmez. Ürün belli değilse
 * tahmin edilmez; kullanıcıya sorulur.
 */
import { asciiFold } from "../web-search/query.ts";
import { secondHandProduct } from "../web-search/secondhand.ts";

export interface ShownProduct {
  title: string;
  brandName: string | null;
}

export type ListingTarget =
  | { status: "product"; product: string }
  | { status: "ambiguous"; options: string[] }
  | { status: "none" };

const fold = (text: string): string => asciiFold(text).toLowerCase();

const REFERENCE =
  /^(bu|bunu|bunun|buna|su|sunu|sunun|o|onu|onun|ona|bunlar\p{L}*|sunlar\p{L}*|onlar\p{L}*|ayni\p{L}*|deminki\p{L}*|yukaridaki\p{L}*|bahsettigin\p{L}*)$/u;
/** Gönderme cümlesinde ürün adı sayılmayan sözcükler. */
const PARTICLE =
  /^(peki|ya|un|in|nin|nun|eli|elini|hali\p{L}*|olani\p{L}*|tane\p{L}*|acaba|hic|simdi|model\p{L}*)$/u;
const ORDINALS: [RegExp, number][] = [
  [/(^| )(ilki|ilkinin|ilkini|birincisi\p{L}*)( |$)/u, 0],
  [/(^| )(ikincisi\p{L}*)( |$)/u, 1],
  [/(^| )(ucuncusu\p{L}*)( |$)/u, 2],
];
const COLOR =
  /^(siyah|beyaz|mavi|kirmizi|yesil|gri|bej|pembe|mor|kahverengi|lacivert|sari|turuncu)/u;
/** Rakam taşısa da model adı olmayan sözcükler (ölçü, adet). */
const UNIT = /^\d+([.,]\d+)?(gb|tb|ml|cm|mm|w|lt|l|kg|g|gr|mah|hz|pcs|li|lu)$/u;
const COMPARE = /(^| )(vs|ile|mi|mu|ve|veya|yoksa)( |$)/u;

const words = (text: string): string[] => text.split(/[^\p{L}\p{N}-]+/u).filter(Boolean);
const isModelToken = (token: string): boolean => /\d/.test(token) && !UNIT.test(fold(token));

/** Gösterilen ürünün kısa adı: seri + model ("iPhone 15") ya da marka + kod ("Sony WH-1000XM5"). */
export function shortProductName(item: ShownProduct): string {
  const tokens = words(item.title);
  const brand = item.brandName?.trim() ?? "";
  const at = tokens.findIndex(isModelToken);
  if (at >= 0) {
    const before = tokens[at - 1] ?? "";
    const model = tokens[at] ?? "";
    const series = before !== "" && !/\d/.test(before) && fold(before) !== fold(brand);
    // "iPhone 15": seri adı yeter (ilanlar çoğunlukla markayı yazmaz). Kodlu modelde marka eklenir.
    if (series && /^\d+$/.test(model)) return `${before} ${model}`;
    return [brand, model].filter(Boolean).join(" ");
  }
  const rest = tokens.filter((token) => fold(token) !== fold(brand)).slice(0, 3);
  return [brand, ...rest].filter(Boolean).join(" ");
}

function distinct(names: readonly string[]): string[] {
  const seen = new Map<string, string>();
  for (const name of names) if (name) seen.set(fold(name), seen.get(fold(name)) ?? name);
  return [...seen.values()];
}

/** Dolgu ve gönderme sözcükleri atılır; "WH-1000XM5" bölünmez, kesme ekleri ("13'ün") sayılmaz. */
const withoutReferences = (text: string): string[] =>
  words(text.replace(/2\s?\.?\s?el\p{L}*/giu, " ").replace(/['’]\p{L}+/gu, " ")).filter((token) => {
    const folded = fold(token);
    return secondHandProduct(token) !== "" && !REFERENCE.test(folded) && !PARTICLE.test(folded);
  });

/** Mesaj sohbetteki bir ürüne gönderme yapıyor mu ("bunun", "ikincisinin"). */
export function refersBack(message: string): boolean {
  const raw = words(message).map(fold);
  return (
    raw.some((token) => REFERENCE.test(token)) ||
    ORDINALS.some(([pattern]) => pattern.test(raw.join(" ")))
  );
}

/** Soruya verilen cevap ürün adı taşıyor mu: model kodu/numarası ya da sıra sözcüğü. */
export function namesProduct(message: string): boolean {
  const folded = words(message).map(fold).join(" ");
  return words(message).some(isModelToken) || ORDINALS.some(([pattern]) => pattern.test(folded));
}

/**
 * "ceketin" -> "ceket", "kameranın" -> "kamera", "kulaklığın" -> "kulaklık". Büyük harfli ad olduğu gibi kalır
 * (özel ada ek kesmeyle yazılır). Ünsüz "n" ile biten yaygın ürün adlarında yalnız "-in" atılır.
 */
function stripGenitive(token: string): string {
  if (token.length <= 5 || /^\p{Lu}/u.test(token) || !/[ıiuü]n$/u.test(token)) return token;
  const keepsN = /(men|fon|yon|kaban)[ıiuü]n$/u.test(token);
  const stem = token.replace(keepsN ? /[ıiuü]n$/u : /n?[ıiuü]n$/u, "");
  return stem.replace(/ğ$/u, "k");
}

/** Gönderme cümlesinde kullanıcının kendisinin verdiği ad: büyük harfli marka ya da en az iki sözcük. */
const isNamed = (tokens: readonly string[]): boolean =>
  tokens.length >= 2 || tokens.some((token) => /^\p{Lu}/u.test(token));

export async function resolveListingTarget(input: {
  message: string;
  /** Arama niyeti metinleri, öncelik sırasıyla; içinde ürün sözcüğü olan ilki kullanılır. */
  intentTexts: readonly string[];
  /** Son gösterilen katalog ürünleri; yalnız gerektiğinde okunur. */
  shown: () => Promise<readonly ShownProduct[]>;
}): Promise<ListingTarget> {
  const raw = words(input.message).map(fold);
  const ordinal = ORDINALS.find(([pattern]) => pattern.test(raw.join(" ")))?.[1];
  const referential = refersBack(input.message);
  const own = withoutReferences(input.message);
  // Kullanıcı ürünü kendisi yazdıysa o aranır ("bu iphone 13'ün ikinci eli").
  if (own.length > 0 && (!referential || own.some(isModelToken))) {
    return { status: "product", product: own.join(" ") };
  }

  if (ordinal !== undefined) {
    const item = (await input.shown())[ordinal];
    return item ? { status: "product", product: shortProductName(item) } : { status: "none" };
  }

  const intentText = input.intentTexts.find((text) => withoutReferences(text).length > 0) ?? "";
  const intent = withoutReferences(intentText);
  const colors = own.flatMap((token) => {
    const color = COLOR.exec(fold(token))?.[1];
    return color && !intent.some((word) => fold(word).startsWith(color))
      ? [token.slice(0, color.length)]
      : [];
  });
  const product = (words_: readonly string[]): ListingTarget => ({
    status: "product",
    product: [...words_, ...colors].join(" "),
  });
  // Gönderme yoksa ("ikinci el var mı") niyetteki arama olduğu gibi kullanılır.
  if (!referential) return intent.length > 0 ? product(intent) : { status: "none" };

  const models = intent.filter(isModelToken);
  // Gönderme yanında ad verildiyse ("bu Samsung'un", "bu Fellow Ode değirmenin") bağlam o adla daraltılır;
  // bağlamda yoksa kullanıcının yazdığı aranır, yeniden sorulmaz.
  const named = own.filter((token) => !COLOR.test(fold(token))).map(stripGenitive);
  if (named.length > 0) {
    const has = (text: string): boolean => named.every((token) => fold(text).includes(fold(token)));
    const inIntent = has(intentText);
    const matches = inIntent
      ? []
      : distinct(
          (await input.shown())
            .filter((item) => has(`${item.brandName ?? ""} ${item.title}`))
            .map(shortProductName),
        );
    if (matches.length === 1) return product(words(matches[0] as string));
    if (!inIntent && matches.length === 0 && isNamed(named)) return product(named);
  }
  if (models.length >= 2 && COMPARE.test(fold(intentText))) {
    return { status: "ambiguous", options: [] };
  }
  if (models.length > 0) {
    return product(intent.filter((token) => !COMPARE.test(fold(token))));
  }
  const names = distinct((await input.shown()).map(shortProductName));
  if (names.length === 1) return product(words(names[0] as string));
  return names.length > 1
    ? { status: "ambiguous", options: names.slice(0, 3) }
    : { status: "none" };
}
