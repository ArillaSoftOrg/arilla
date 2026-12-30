/**
 * Tematik vitrinler (karar 0358). Vitrin yeni bir varlık değil, yayınlanmış bir temadır
 * (`trend_term(kind='theme')`); üyelik `trend_term_link`tedir. Koleksiyon kopyalanmaz: ana
 * kategorisinde, "Tüm koleksiyonlar"da ve birden çok vitrinde aynı anda görünebilir.
 */

/** Sayfada bir vitrinde en çok kaç kart; fazlası "Tüm koleksiyonlar"dadır. */
export const SHOWCASE_CARD_LIMIT = 4;
export const SHOWCASE_DEFAULT_MAX_VISIBLE = 3;
export const SHOWCASE_MAX_VISIBLE_CEILING = 10;

export type ShowcasePhase = "draft" | "scheduled" | "live" | "ended" | "archived";

export interface ShowcaseState {
  published: boolean;
  from: Date | null;
  until: Date | null;
  archivedAt: Date | null;
}

/** Başlangıç dahil, bitiş hariç (trend takvimiyle aynı, karar 0319). */
export function showcasePhase(state: ShowcaseState, now: Date): ShowcasePhase {
  if (state.archivedAt) return "archived";
  if (!state.published) return "draft";
  if (state.from && now < state.from) return "scheduled";
  if (state.until && now >= state.until) return "ended";
  return "live";
}

export interface ShowcaseCandidate extends ShowcaseState {
  id: number;
  slug: string;
  label: string;
  description: string | null;
  sortOrder: number;
  /** Gizli terim (`is_visible = false`) vitrin olarak da gösterilmez. */
  isVisible: boolean;
  members: { trendId: number; position: number | null }[];
}

export interface PublicShowcase {
  slug: string;
  label: string;
  description: string | null;
  /** Vitrin sırasıyla TÜM kamuya açık üyeler; kart sınırını sunum uygular. */
  trendIds: number[];
  /** Yönetici sıra vermişse true: sunum sırayı değiştirmez. */
  curated: boolean;
}

/**
 * Vitrin içi sıra: verilmiş konum önce, konumsuzlar genel koleksiyon sırasıyla arkada.
 * `listedIds` genel sıradaki kamuya açık koleksiyonlardır; dışındaki üyeler elenir.
 */
export function orderShowcaseMembers(
  members: ShowcaseCandidate["members"],
  listedIds: readonly number[],
): number[] {
  const rank = new Map(listedIds.map((id, index) => [id, index]));
  return members
    .filter((m) => rank.has(m.trendId))
    .sort(
      (a, b) =>
        (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER) ||
        (rank.get(a.trendId) ?? 0) - (rank.get(b.trendId) ?? 0),
    )
    .map((m) => m.trendId);
}

/** Yayında, görünür ve en az bir kamuya açık koleksiyonu olan ilk `maxVisible` vitrin. */
export function selectShowcases(
  candidates: readonly ShowcaseCandidate[],
  listedIds: readonly number[],
  maxVisible: number,
  now: Date,
): PublicShowcase[] {
  return [...candidates]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
    .filter((c) => c.isVisible && showcasePhase(c, now) === "live")
    .map((c) => ({
      slug: c.slug,
      label: c.label,
      description: c.description,
      trendIds: orderShowcaseMembers(c.members, listedIds),
      curated: c.members.some((m) => m.position !== null),
    }))
    .filter((c) => c.trendIds.length > 0)
    .slice(0, Math.max(0, maxVisible));
}
