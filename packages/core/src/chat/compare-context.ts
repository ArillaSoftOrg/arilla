/**
 * Karşılaştırma bağlamı (karar 0272; saf). Tek sorumluluk: mesajda eksik kalanı sohbetten tamamlamak.
 * Eş model yalnız ÖNCEKİ KULLANICI MESAJLARINDAN gelir ve tek aday varsa seçilir; tahmin yapılmaz.
 */
import { queryWantsAccessoryNoun } from "./compare-fit-guard.ts";
import {
  hasModel,
  isNameWord,
  parseComparison,
  parseSegments,
  withFamily,
} from "./compare-intent.ts";

/** Eş model için geriye bakılan en fazla kullanıcı mesajı. */
export const COMPARISON_HISTORY = 4;

export interface ComparisonContext {
  /** Bu turun niyet metni; yalnız ürün ailesi ("macbook air") için. */
  query: string;
  /** Önceki kullanıcı mesajları, EN YENİ önce. */
  earlier?: readonly string[];
}

/** Model sanılabilecek ama özellik/ölçü olan sözcükler ("5g", "4k"). */
const FEATURE = /^\d+(?:g|k|d)$/u;
const MEASURE = new Set("numara beden yaş yaşında adet kişilik kapılı gözlü parça".split(" "));

/** Sohbetten eş alınabilecek model: "s24", "m4" ya da adıyla birlikte "iphone 15". */
function modelToken(option: string): string | null {
  const words = option.split(" ");
  const found = words.find((w, i) => {
    if (!hasModel(w) || FEATURE.test(w) || MEASURE.has(words[i + 1] ?? "")) return false;
    if (/^\p{L}+\d/u.test(w)) return true;
    return /^\d{2,4}\p{L}?$/u.test(w) && words.slice(0, i).some(isNameWord);
  });
  return found ?? null;
}

const prefixOf = (option: string): string =>
  option
    .split(" ")
    .find(hasModel)
    ?.match(/^\p{L}*/u)?.[0] ?? "";

const modelsIn = (message: string): string[] =>
  parseSegments(message).filter((o) => modelToken(o) !== null);

/**
 * Eş model: model adlandıran en son mesajdan. O mesaj da tek modelli bir takip sorusuysa bir önceki de
 * adaydır. Aynı seriden (harf öneki) TEK aday kalmazsa tahmin edilmez.
 */
function partnerFor(option: string, earlier: readonly string[]): string | null {
  const at = earlier.findIndex((message) => modelsIn(message).length > 0);
  if (at < 0) return null;
  const latest = earlier[at] as string;
  const candidates = modelsIn(latest);
  if (parseComparison(latest)?.length === 1) {
    candidates.push(
      ...(earlier
        .slice(at + 1)
        .map(modelsIn)
        .find((m) => m.length > 0) ?? []),
    );
  }
  const key = option.split(" ").find(hasModel);
  const others = new Map(
    candidates
      .filter((c) => modelToken(c) !== key)
      .map((c) => [modelToken(c) as string, c] as const),
  );
  const [only] = others.values();
  if (others.size !== 1 || !only) return null;
  return prefixOf(only) === prefixOf(option) && !queryWantsAccessoryNoun(only) ? only : null;
}

/**
 * Aranacak seçenekler. Uzunluk 1: model söylendi ama neyle karşılaştırılacağı belli değil (arayüz bunu
 * söyler). `null`: karşılaştırma değil.
 */
export function resolveComparison(message: string, context: ComparisonContext): string[] | null {
  const parsed = parseComparison(message);
  if (!parsed) return null;
  let options = parsed;
  if (options.length === 1) {
    const partner = partnerFor(options[0] as string, context.earlier ?? []);
    if (partner) {
      const own = (options[0] as string).split(" ");
      options = [partner, withFamily(own, partner.split(" ")).join(" ")];
    }
  }
  if (options.some((o) => o.split(" ").some(isNameWord))) return options;
  if (options.every((o) => !hasModel(o))) return options;
  // Hiçbir seçenekte ürün adı yok ("m4 mü m5 mi?"): aile niyet metninden ya da önceki mesajdan.
  const named = [context.query, ...(context.earlier ?? [])]
    .map((text) => parseSegments(text).find((s) => s.split(" ").some(isNameWord)) ?? "")
    .find((s) => s !== "");
  return options.map((o) => withFamily(o.split(" "), (named ?? "").split(" ")).join(" "));
}
