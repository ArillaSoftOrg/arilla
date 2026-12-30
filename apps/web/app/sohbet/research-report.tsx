import type { ResearchRunView } from "@arilla/core";
import { Fragment, type ReactNode } from "react";
import { RESEARCH_COPY } from "./research-copy.ts";
import styles from "./sohbet.module.css";

/**
 * Araştırma cevabının saf görünümü (karar 0277). Kaynak numarası, yorum işareti ve teknik not
 * gösterilmez; iddia-kaynak eşleşmesi veride kalır ve Kaynaklar panelinde okunur. Eski koşular da
 * aynı bileşenden çizilir.
 */
type Report = NonNullable<ResearchRunView["report"]>;
type Sentence = Report["verdict"][number];

/** Yalnız **kalın** yorumlanır; gerisi düz metindir (React kaçışlar, HTML/bağlantı üretilmez). */
export function boldText(text: string): ReactNode {
  const parts = text.split(/\*\*([^*]+)\*\*/);
  return parts.map((part, index) => {
    const key = `${index}-${part}`;
    if (index % 2 === 1) return <strong key={key}>{part}</strong>;
    return <Fragment key={key}>{part.replaceAll("**", "")}</Fragment>;
  });
}

const PARAGRAPH_SENTENCES = 3;
const LEANS_BACK =
  /^\**(bu|bunun|bunlar|bunların|onun|onların|o yüzden|ancak|ama|fakat|ayrıca|üstelik|buna|öte yandan|yine de|dolayısıyla)(?!\p{L})/iu;

/** Yoğun paragraf bölünür; öncekine yaslanan cümle yeni paragraf açmaz. */
export function paragraphs<T extends { text: string }>(sentences: readonly T[]): T[][] {
  const out: T[][] = [];
  for (const sentence of sentences) {
    const last = out.at(-1);
    if (last && (last.length < PARAGRAPH_SENTENCES || LEANS_BACK.test(sentence.text))) {
      last.push(sentence);
    } else out.push([sentence]);
  }
  // Tek cümlelik artık paragraf bırakılmaz.
  const tail = out.at(-1);
  if (out.length > 1 && tail?.length === 1) out.at(-2)?.push(...(out.pop() as T[]));
  return out;
}

function Paragraphs({
  sentences,
  className,
}: {
  sentences: readonly Sentence[];
  className?: string;
}) {
  return paragraphs(sentences).map((group) => (
    <p key={group[0]?.text} className={className}>
      {group.map((sentence, index) => (
        <Fragment key={sentence.text}>
          {index > 0 ? " " : ""}
          {boldText(sentence.text)}
        </Fragment>
      ))}
    </p>
  ));
}

export function ReportText({
  report,
  between = null,
}: {
  report: Report;
  /** Giriş (hüküm) ile ayrıntı bölümleri arasına giren içerik: ürün kartları (karar 0306). */
  between?: ReactNode;
}) {
  return (
    <>
      {report.title ? <h3 className={styles.researchTitle}>{report.title}</h3> : null}
      {report.verdict.length > 0 ? (
        <Paragraphs sentences={report.verdict} />
      ) : (
        <p>{RESEARCH_COPY.noVerdict}</p>
      )}
      {between}
      {report.sections.map((section) => {
        const Heading = section.sub ? "h5" : "h4";
        return (
          <section
            key={`${section.title}-${section.sentences[0]?.text}`}
            className={styles.researchSection}
          >
            {section.title ? (
              <Heading className={section.sub ? styles.researchSubheading : styles.researchHeading}>
                {section.title}
              </Heading>
            ) : null}
            {section.list ? (
              <ul className={styles.researchList}>
                {section.sentences.map((sentence) => (
                  <li key={sentence.text}>{boldText(sentence.text)}</li>
                ))}
              </ul>
            ) : (
              <Paragraphs sentences={section.sentences} />
            )}
          </section>
        );
      })}
      {/* İstenip araştırılamayan konu susularak geçilmez (karar 0280). */}
      {report.gaps?.length ? <p>{report.gaps.join(" ")}</p> : null}
    </>
  );
}

const MAX_CELL = 60;

/**
 * Tablo yalnız karşılaştırmadır: tek ürünün ham değer listesi ve kaynaktan olduğu gibi gelen uzun
 * cümleler gösterilmez (veri raporda kalır).
 */
export function comparisonRows(table: Report["table"], entities: number): Report["table"] {
  if (entities < 2) return [];
  return table.flatMap((row) => {
    const cells = row.cells.filter((cell) => cell.value.length <= MAX_CELL);
    return cells.length > 1 ? [{ ...row, cells }] : [];
  });
}

/**
 * Karar 0348: kartlar koşunun bulduğu ürünlerden çizilir. Koşu en az bir ürün bulduysa eşleştirmesi
 * yetişmeyen model yeniden aranmaz: tek yavaş arama hazır kartları bekletir. Hiç ürün yoksa kaydı
 * olmayan modeller (`ids: null`) aranır.
 */
export function catalogLookups(
  entities: readonly string[],
  products: Readonly<Record<string, readonly number[]>>,
): { entity: string; ids: readonly number[] | null }[] {
  const found = entities.some((entity) => products[entity]?.length);
  return entities.flatMap((entity) => {
    const ids = products[entity] ?? null;
    return ids === null && found ? [] : [{ entity, ids }];
  });
}

/** Satış bağlantısı olmayan modeller için en fazla iki kısa cümle; bütçe ile yokluk ayrıdır. */
export function purchaseNotes(
  entities: readonly string[],
  unavailable: readonly string[],
  overBudget: readonly string[],
): string[] {
  const names = (list: readonly string[]) =>
    list.length === entities.length ? null : list.join(", ");
  return [
    ...(unavailable.length > 0
      ? [RESEARCH_COPY.noOffer(names(unavailable), unavailable.length)]
      : []),
    ...(overBudget.length > 0
      ? [RESEARCH_COPY.overBudget(names(overBudget), overBudget.length)]
      : []),
  ];
}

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

/** Varsayılan kapalı, yerel `<details>`: klavye ve ekran okuyucu davranışı tarayıcıdan gelir. */
export function ResearchSources({ entries }: { entries: readonly SourceEntry[] }) {
  if (entries.length === 0) return null;
  return (
    <details className={styles.researchDetails}>
      <summary>
        {RESEARCH_COPY.sources} · {entries.length}
      </summary>
      <ul className={styles.researchSources}>
        {entries.map((source) => (
          <li key={source.url}>
            {/* Üçüncü taraftan simge çekilmez (karar 0009): yayıncının baş harfi. */}
            <span className={styles.researchSourceIcon} aria-hidden="true">
              {source.publisher.charAt(0).toLocaleUpperCase("tr")}
            </span>
            <span>
              <span className={styles.researchSourceMeta}>
                {source.publisher} · {RESEARCH_COPY.tier[source.tier]}
              </span>
              <a href={source.url} target="_blank" rel="nofollow noopener noreferrer">
                {source.title}
              </a>
              {source.supports.length > 0 ? (
                <span className={styles.researchSourceMeta}>
                  {RESEARCH_COPY.supports(source.supports.join(" · "))}
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
