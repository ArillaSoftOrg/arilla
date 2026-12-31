import type { ResearchRunView } from "@arilla/core";

type Report = NonNullable<ResearchRunView["report"]>;

export interface SourceEntry {
  url: string;
  title: string;
  publisher: string;
  tier: Report["sources"][number]["tier"];
  /** Cevapta bu kaynağa dayanan bilgiler ("ürün: özellik"). */
  supports: string[];
}

const sameUrl = (url: string) => url.replace(/[#?].*$/, "").replace(/\/+$/, "");

/** Aynı sayfa tek satır; dayandığı bilgiler cevapta gerçekten atıf alanlardır. */
export function sourceEntries(report: Report, claims: ResearchRunView["claims"]): SourceEntry[] {
  const cited = new Set([
    ...report.verdict.flatMap((s) => s.claimIds),
    ...report.sections.flatMap((s) => s.sentences.flatMap((x) => x.claimIds)),
    ...report.table.flatMap((row) => row.cells.map((cell) => cell.claimId)),
  ]);
  const entries = new Map<string, SourceEntry>();
  for (const source of report.sources) {
    const key = sameUrl(source.url);
    const entry = entries.get(key) ?? {
      url: source.url,
      title: source.title || source.domain,
      publisher: source.domain.replace(/^www\./, ""),
      tier: source.tier,
      supports: [],
    };
    for (const claim of claims) {
      if (claim.sourceId !== source.id || !cited.has(claim.id)) continue;
      const label = `${claim.entity}: ${claim.attribute}`;
      if (!entry.supports.includes(label)) entry.supports.push(label);
    }
    entries.set(key, entry);
  }
  return [...entries.values()];
}
