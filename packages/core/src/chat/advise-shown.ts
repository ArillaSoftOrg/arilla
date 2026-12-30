/**
 * Karar 0356: gösterilen listeyle ilgili seçim sorusu ("Hangisini önerirsin?") yeni aramaya dönüşmez;
 * kullanıcının gördüğü liste ortak danışmana gider ve cevap sohbet mesajı olur. Seçilen ürünler
 * mevcut cevap atıflarıyla (karar 0270) kart olarak bağlanır.
 */
import type { Database } from "@arilla/db";
import type { SearchResultItem } from "../search/result-types.ts";
import type { AdvisorItem } from "./advisor/evidence.ts";
import type { AdvisorView } from "./advisor/validate.ts";
import { type AnalysisDeps, adviseList, advisorText } from "./analysis.ts";
import type { SearchIntent } from "./contract.ts";
import { itemsFromSnapshot } from "./snapshot.ts";
import type { SnapshotRow } from "./turn-store.ts";

const words = (text: string): string[] =>
  text
    .toLocaleLowerCase("tr-TR")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * Soru gösterilen ürünlerle mi ilgili? Danışmanlık isteniyorsa ya da karşılaştırılan modellerin
 * TÜMÜ listede görünüyorsa evet; listede olmayan bir model anılıyorsa dış araştırma gerekir.
 */
export function asksAboutShown(input: {
  wantsAdvice: boolean;
  compare: { models: readonly string[] } | null;
  shown: readonly string[];
}): boolean {
  if (input.shown.length === 0) return false;
  if (input.compare) {
    const lines = input.shown.map((line) => new Set(words(line)));
    return input.compare.models.every((model) => {
      const wanted = words(model);
      return lines.some((line) => wanted.every((word) => line.has(word)));
    });
  }
  return input.wantsAdvice;
}

/** Değerlendirme -> saklanan cevap: seçimler `p<sıra>` atfıyla snapshot satırlarına bağlanır. */
export function shownAnswer(
  view: AdvisorView,
  snapshot: SnapshotRow,
): { message: string; answer: Record<string, unknown> } {
  const refs = view.picks.flatMap((pick) => {
    const index = snapshot.items.findIndex((item) => item.productId === pick.productId);
    const row = snapshot.items[index];
    return row
      ? [{ ref: `p${index + 1}`, productId: row.productId, rank: row.rank, title: pick.title }]
      : [];
  });
  return {
    message: advisorText(view),
    answer: {
      validated: true,
      advisor: true,
      paragraphs: refs.map((entry) => ({
        text: entry.title,
        evidence: [{ item: entry.ref, field: "title", quote: entry.title }],
      })),
      source: { turnId: snapshot.turnId, viewKey: snapshot.viewKey },
      refs: refs.map(({ ref, productId, rank }) => ({ ref, productId, rank })),
    },
  };
}

/** Arama kartı -> danışman girdisi (tüm yüzeyler aynı alanları verir). */
type AdvisorSource = Pick<
  SearchResultItem,
  "productId" | "slug" | "title" | "brandName" | "minPrice" | "offerCount"
> &
  Partial<Pick<SearchResultItem, "merchantName" | "foreignPrice">>;

export function advisorItemsOf(items: readonly AdvisorSource[]): AdvisorItem[] {
  return items.map((item) => ({
    productId: item.productId,
    slug: item.slug,
    title: item.title,
    brandName: item.brandName,
    merchantName: item.merchantName ?? null,
    minPrice: item.minPrice,
    offerCount: item.offerCount,
    foreignPrice: item.foreignPrice ? { fxDate: item.foreignPrice.fxDate } : null,
  }));
}

export async function adviseShown(
  db: Database,
  input: { userId: number; text: string; intent: SearchIntent; snapshot: SnapshotRow },
  deps: AnalysisDeps = {},
): Promise<{ message: string; answer: Record<string, unknown> } | null> {
  const items = advisorItemsOf(itemsFromSnapshot(input.snapshot));
  const topic = input.intent.query ?? "";
  const view = await adviseList(
    db,
    {
      userId: input.userId,
      query: [topic, input.text].filter(Boolean).join(" — "),
      modelQuery: topic,
      items,
      budget: { minTry: input.intent.priceMin, maxTry: input.intent.priceMax },
    },
    deps,
  );
  return view ? shownAnswer(view, input.snapshot) : null;
}
