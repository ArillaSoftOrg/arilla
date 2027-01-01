/**
 * Decision 0411: adult and sexual-health products are not searched, listed or sent to any provider.
 * Pure and deterministic. The rules live in `adult-rules.json`; the ingest service keeps an identical
 * copy (a test enforces it) and applies it to product titles.
 */
import rules from "./adult-rules.json" with { type: "json" };

export type AdultVerdict = "restricted" | "ambiguous" | "allowed";

interface Rule {
  include: string;
  exclude?: string;
}

const compile = (list: readonly Rule[]) =>
  list.map((rule) => ({
    include: new RegExp(rule.include, "u"),
    exclude: rule.exclude ? new RegExp(rule.exclude, "u") : null,
  }));

const RESTRICTED = compile(rules.restricted);
const AMBIGUOUS = compile(rules.ambiguous);

const FOLD = new Map([...rules.fold.from].map((char, i) => [char, rules.fold.to[i] as string]));

/** Folded, lower case, single spaced and padded, so that rules can anchor words with spaces. */
function fold(text: string): string {
  const ascii = [...text.normalize("NFC")].map((char) => FOLD.get(char) ?? char).join("");
  return ` ${ascii
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()} `;
}

export function classifyAdultText(text: string): AdultVerdict {
  const folded = fold(text);
  const hit = (list: ReturnType<typeof compile>) =>
    list.some((rule) => rule.include.test(folded) && !rule.exclude?.test(folded));
  if (hit(RESTRICTED)) return "restricted";
  return hit(AMBIGUOUS) ? "ambiguous" : "allowed";
}

export function isRestrictedText(text: string | null | undefined): boolean {
  return typeof text === "string" && classifyAdultText(text) === "restricted";
}

const REFUSAL = "Cinsel sağlık ürünlerini ve yetişkinlere yönelik ürünleri arayamıyorum.";
const GIFT_CONTEXT = / (hediye|esim|esime|sevgili) ?/;

export const ADULT_CLARIFY_TEXT = "Bunu ne için kullanacaksın? Ona göre arayayım.";

/** Short, neutral refusal; gift alternatives only when the request was about a gift. */
export function adultRefusal(text: string): string {
  return GIFT_CONTEXT.test(fold(text))
    ? `${REFUSAL} Hediye için parfüm, takı ya da cilt bakımı seçeneklerine bakabiliriz.`
    : `${REFUSAL} Başka bir ürün arıyorsan yardımcı olurum.`;
}
