import { findResearchProducts, type ResearchRunView } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { ProductCard } from "@arilla/ui";
import { Suspense } from "react";
import { cardPriceProps } from "../lib/search/search-results.tsx";
import { addressed, RESEARCH_COPY } from "./research-copy.ts";
import { ResearchLive } from "./research-live.tsx";
import styles from "./sohbet.module.css";

type Report = NonNullable<ResearchRunView["report"]>;
type Sentence = Report["verdict"][number];

/** Cümlenin dayandığı kaynakların numaraları (rapordaki kaynak listesi sırası). */
function numbersFor(sentence: Sentence, run: ResearchRunView, report: Report): number[] {
  const sources = sentence.claimIds.map((id) => run.claims.find((c) => c.id === id)?.sourceId);
  const numbers = sources.map((id) => report.sources.findIndex((s) => s.id === id) + 1);
  return [...new Set(numbers.filter((n) => n > 0))].sort((a, b) => a - b);
}

function Sentences({
  sentences,
  run,
  report,
}: {
  sentences: readonly Sentence[];
  run: ResearchRunView;
  report: Report;
}) {
  return (
    <ul className={styles.researchList}>
      {sentences.map((sentence) => (
        <li key={sentence.text}>
          {sentence.text}
          {numbersFor(sentence, run, report).map((n) => (
            <a key={n} className={styles.researchRef} href={`#kaynak-${run.assistantSeq}-${n}`}>
              [{n}]
            </a>
          ))}
          {sentence.inference ? (
            <span className={styles.researchBadge}>{RESEARCH_COPY.inference}</span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** Fiyat ve ürün yalnız katalogdan; her gösterimde güncel okunur. */
async function CatalogMatches({ entities }: { entities: readonly string[] }) {
  const matches = await Promise.all(
    entities.map(async (entity) => ({
      entity,
      items: await findResearchProducts(getDatabase(), entity).catch(() => []),
    })),
  );
  const items = [
    ...new Map(matches.flatMap((m) => m.items).map((item) => [item.productId, item])).values(),
  ];
  return (
    <section>
      <h4 className={styles.researchHeading}>{RESEARCH_COPY.catalog}</h4>
      {items.length > 0 ? (
        <ul className={styles.researchCards}>
          {items.map((item) => (
            <li key={item.productId}>
              <ProductCard
                href={`/urun/${item.slug}`}
                title={item.title}
                imageUrl={item.primaryImageUrl}
                brand={item.brandName}
                imageLoading="lazy"
                imageSizes="152px"
                quiet
                {...cardPriceProps(item)}
              />
              {/* Yenilenmiş/teşhir ürün sıfır gibi sunulmaz. */}
              {item.condition ? <p className={styles.resultsNote}>{item.condition}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {matches
        .filter((m) => m.items.length === 0)
        .map((m) => (
          <p key={m.entity} className={styles.resultsNote}>
            {RESEARCH_COPY.notInCatalog(m.entity)}
          </p>
        ))}
    </section>
  );
}

/** Ortak marka öneki sütun başlıklarından düşer ("Samsung Galaxy S24" → "S24"). */
function shortNames(entities: readonly string[]): string[] {
  const words = entities.map((entity) => entity.split(" "));
  let shared = 0;
  while (
    entities.length > 1 &&
    words.every((w) => w.length > shared + 1 && w[shared] === words[0]?.[shared])
  ) {
    shared += 1;
  }
  return words.map((w) => w.slice(shared).join(" "));
}

function ReportView({
  run,
  report,
  name,
}: {
  run: ResearchRunView;
  report: Report;
  name: string | null;
}) {
  return (
    <div className={styles.research}>
      {run.intro ? (
        <p className={styles.researchLead}>
          {addressed(name, RESEARCH_COPY.researched(run.intro))}
        </p>
      ) : null}
      <section>
        <h3 className={styles.researchHeading}>{RESEARCH_COPY.verdict}</h3>
        {report.verdict.length > 0 ? (
          <Sentences sentences={report.verdict} run={run} report={report} />
        ) : (
          <p>{RESEARCH_COPY.noVerdict}</p>
        )}
      </section>
      <Suspense fallback={null}>
        <CatalogMatches entities={run.entities} />
      </Suspense>
      {report.sections.map((section) => (
        <section key={section.title}>
          <h4 className={styles.researchHeading}>{section.title}</h4>
          <Sentences sentences={section.sentences} run={run} report={report} />
        </section>
      ))}
      {report.table.length > 0 ? (
        <section className={styles.researchScroll} aria-label={RESEARCH_COPY.table}>
          <h4 className={styles.researchHeading}>{RESEARCH_COPY.table}</h4>
          <table className={styles.researchTable}>
            <thead>
              <tr>
                <td />
                {shortNames(run.entities).map((entity, index) => (
                  <th key={run.entities[index]} scope="col">
                    {entity}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.table.map((row) => (
                <tr key={row.attribute}>
                  <th scope="row">{row.attribute}</th>
                  {run.entities.map((entity) => (
                    <td key={entity}>{row.cells.find((c) => c.entity === entity)?.value ?? "—"}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      {report.unknowns.length > 0 ? (
        <section>
          <h4 className={styles.researchHeading}>{RESEARCH_COPY.unknowns}</h4>
          <ul className={styles.researchList}>
            {report.unknowns.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      ) : null}
      <details>
        <summary className={styles.researchHeading}>
          {RESEARCH_COPY.sources} ({report.sources.length})
        </summary>
        <ol className={styles.researchList}>
          {report.sources.map((source, index) => (
            <li key={source.id} id={`kaynak-${run.assistantSeq}-${index + 1}`}>
              [{index + 1}]{" "}
              <a href={source.url} target="_blank" rel="nofollow noopener noreferrer">
                {source.title || source.domain}
              </a>
              <span className={styles.researchBadge}>{RESEARCH_COPY.tier[source.tier]}</span>
            </li>
          ))}
        </ol>
      </details>
      <p className={styles.resultsNote}>{RESEARCH_COPY.note}</p>
    </div>
  );
}

/** Bir asistan mesajının altındaki araştırma bloğu. */
export function ChatResearch({
  run,
  name,
  conversationId,
  latest,
}: {
  run: ResearchRunView;
  name: string | null;
  conversationId: string;
  /** Yalnız son asistan mesajında bekleyen koşu canlı izlenir ve yürütülür. */
  latest: boolean;
}) {
  if (run.status === "queued" || run.status === "running") {
    return latest ? (
      <ResearchLive conversationId={conversationId} seq={run.assistantSeq} name={name} />
    ) : null;
  }
  if (run.status === "clarify" && run.clarify) {
    return (
      <p className={styles.researchLead}>
        {addressed(name, RESEARCH_COPY.clarifying)} {run.clarify}
      </p>
    );
  }
  if (run.status === "cancelled" && run.failure === "user") {
    return <p className={styles.resultsNote}>{RESEARCH_COPY.stopped}</p>;
  }
  if (run.status === "failed") {
    return (
      <p className={styles.resultsNote}>
        {run.failure === "budget" ? RESEARCH_COPY.budget : RESEARCH_COPY.failed}
      </p>
    );
  }
  return run.status === "done" && run.report ? (
    <ReportView run={run} report={run.report} name={name} />
  ) : null;
}
