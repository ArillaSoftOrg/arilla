/** Mobil sohbet sunumu (karar 0300): saf yardımcılar. DOM yok. */
import type { ClarifyQuestion } from "@arilla/core";

/** docs/design.md referans noktası: altı mobil sohbet düzeni. */
export const MOBILE_QUERY = "(max-width: 639.98px)";

function fold(text: string): string {
  return text.toLocaleLowerCase("tr-TR").replace(/[^\p{L}\p{N}?]+/gu, "");
}

/**
 * Panel başlığı ile sohbetteki asistan metni aynı soruyu iki kez göstermesin:
 * metin yalnız sorunun kendisiyse panel başlığı gösterilir ve sohbetteki kopya gizlenir; metin
 * soruyu (ya da kendi sorusunu) zaten içeriyorsa sohbet metni kalır, panel kısa genel başlık alır.
 */
export function panelHeading(
  content: string,
  title: string,
  generic: string,
): { heading: string; hideMessage: boolean } {
  const c = fold(content).replaceAll("?", "");
  const t = fold(title).replaceAll("?", "");
  if (c === "" || c === t) return { heading: title, hideMessage: c !== "" };
  if (c.includes(t) || content.includes("?")) return { heading: generic, hideMessage: false };
  return { heading: title, hideMessage: false };
}

/** Çoklu seçim (karar 0283): "Fark etmez" (`any`) ile diğer seçenekler birbirini dışlar. */
export function toggleSelection(
  question: ClarifyQuestion,
  selected: readonly string[],
  value: string,
): string[] {
  const option = question.options.find((o) => o.value === value);
  if (!option) return [...selected];
  if (option.any) return selected.includes(value) ? [] : [value];
  const withoutAny = selected.filter((v) => !question.options.find((o) => o.value === v)?.any);
  return withoutAny.includes(value)
    ? withoutAny.filter((v) => v !== value)
    : [...withoutAny, value];
}

/** Aksiyonun amacı: aynı amaca giden öneriler tek sayılır (fiyatı düşür, bir süzgeci gevşet...). */
function purposeOf(action: unknown): string | null {
  if (typeof action !== "object" || action === null) return null;
  const a = action as Record<string, unknown>;
  switch (a.kind) {
    case "set_price":
      return "price_down";
    case "set_sort":
      return a.sort === "cheapest" ? "price_down" : `sort:${String(a.sort)}`;
    case "remove_filter":
      return `relax:${String(a.field)}`;
    case "add_attribute":
      return `attr:${String(a.key)}`;
    case "compare":
      return "compare";
    default:
      return null;
  }
}

/** Aynı aksiyona ya da aynı amaca giden takip önerileri tek kez gösterilir (sıra korunur). */
export function dedupeFollowUps<T extends { label: string; action: unknown }>(
  items: readonly T[],
): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const purpose = purposeOf(item.action);
    const keys = [
      `a:${JSON.stringify(item.action)}`,
      `l:${fold(item.label)}`,
      ...(purpose ? [`p:${purpose}`] : []),
    ];
    if (keys.some((key) => seen.has(key))) return false;
    for (const key of keys) seen.add(key);
    return true;
  });
}
