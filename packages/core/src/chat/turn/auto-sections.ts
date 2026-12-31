/**
 * Otomatik internet aramasının (karar 0357) bölüm dizilişi ve metinleri; web ve mobil aynısını
 * kullanır (karar 0389). Saf dosya: import yok.
 */
export const CHAT_LIVE_AUTO_COPY = {
  intro: "Aradığın ürünü katalogda bulamadım, internette de baktım.",
  exactTitle: "Aradığın ürünün internetteki karşılıkları",
  noExact: "Aradığın ürünün tam karşılığını internette de bulamadım.",
  similarTitle: "Benzer ürünler",
  noneFound: "İnternette de baktım ama uygun ürün bulamadım.",
  exactTitleFor: (name: string) => `${name}: internetteki karşılıkları`,
  noExactFor: (name: string) => `${name} için tam karşılığı internette de bulamadım.`,
  similarTitleFor: (name: string) => `${name}: benzer ürünler`,
  noneFoundFor: (name: string) => `${name} için internette uygun ürün bulamadım.`,
} as const;

interface Group<L> {
  target: string | null;
  live: L;
  exactRefs: string[];
  similarRefs: string[];
}

export type AutoSection<L> =
  | { kind: "note"; key: string; text: string }
  | { kind: "cards"; key: string; live: L; title: string };

/** Girişten sonraki bölümler, sırayla: her ürün için tam karşılıklar, sonra benzerler. */
export function autoLiveSections<L extends { status: string; refs: string[] }>(payload: {
  groups: readonly Group<L>[];
}): AutoSection<L>[] {
  const many = payload.groups.length > 1;
  const C = CHAT_LIVE_AUTO_COPY;
  return payload.groups.flatMap((group, index): AutoSection<L>[] => {
    const { live, exactRefs, similarRefs, target } = group;
    const name = many && target ? target : null;
    if (live.status === "empty") {
      const text = name ? C.noneFoundFor(name) : C.noneFound;
      return [{ kind: "note", key: `${index}`, text }];
    }
    if (live.status !== "ok" || live.refs.length === 0) return [];
    const exact: AutoSection<L> =
      exactRefs.length > 0
        ? {
            kind: "cards",
            key: `${index}-tam`,
            live: { ...live, refs: exactRefs },
            title: name ? C.exactTitleFor(name) : C.exactTitle,
          }
        : { kind: "note", key: `${index}-tam`, text: name ? C.noExactFor(name) : C.noExact };
    if (similarRefs.length === 0) return [exact];
    return [
      exact,
      {
        kind: "cards",
        key: `${index}-benzer`,
        live: { ...live, refs: similarRefs },
        title: name ? C.similarTitleFor(name) : C.similarTitle,
      },
    ];
  });
}
