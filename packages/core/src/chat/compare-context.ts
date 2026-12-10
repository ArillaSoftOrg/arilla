/**
 * Karşılaştırma bağlamı (karar 0272; saf). Tek sorumluluk: mesajda eksik kalanı sohbetten tamamlamak.
 * Eş model yalnız ÖNCEKİ KULLANICI MESAJLARINDAN gelir ve tek aday varsa seçilir; tahmin yapılmaz.
 */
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

const modelKey = (option: string): string => option.split(" ").find(hasModel) ?? option;

function partnerFor(option: string, earlier: readonly string[]): string | null {
  for (const message of earlier) {
    const models = parseSegments(message).filter(hasModel);
    if (models.length === 0) continue;
    const others = models.filter((m) => modelKey(m) !== modelKey(option));
    return others.length === 1 ? (others[0] as string) : null;
  }
  return null;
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
