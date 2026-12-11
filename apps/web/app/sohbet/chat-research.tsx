import { findResearchProducts, type ResearchRunView } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { ProductCard, VisuallyHidden } from "@arilla/ui";
import { Suspense } from "react";
import { cardPriceProps } from "../lib/search/search-results.tsx";
import { addressed, RESEARCH_COPY } from "./research-copy.ts";
import { ResearchLive } from "./research-live.tsx";
import { ResearchSteps } from "./research-steps.tsx";
import styles from "./sohbet.module.css";

type Report = NonNullable<ResearchRunView["report"]>;
type Sentence = Report["verdict"][number];

/** Cümlenin dayandığı kaynakların numaraları (rapordaki kaynak listesi sırası). */
function numbersFor(sentence: Sentence, run: ResearchRunView, report: Report): number[] {
  const sources = sentence.claimIds.map((id) => run.claims.find((c) => c.id === id)?.sourceId);
  const numbers = sources.map((id) => report.sources.findIndex((s) => s.id === id) + 1);
  return [...new Set(numbers.filter((n) => n > 0))].sort((a, b) => a - b);
}

/** Cümleler akıcı tek paragraf; yorum cümlesi küçük işaretle ayrılır. */
function Paragraph({
  sentences,
  run,
  report,
  lead = false,
}: {
  sentences: readonly Sentence[];
  run: ResearchRunView;
  report: Report;
  lead?: boolean;
}) {
  return (
    <p className={lead ? styles.researchVerdict : styles.researchText}>
      {sentences.map((sentence) => (
        <span key={sentence.text}>
          {sentence.text}
          {sentence.inference ? (
            <>
              <span className={styles.researchMark} aria-hidden="true">
                ✦
              </span>
              <VisuallyHidden> ({RESEARCH_COPY.inference})</VisuallyHidden>
            </>
          ) : null}
          {numbersFor(sentence, run, report).map((n) => (
            <a key={n} className={styles.researchRef} href={`#kaynak-${run.assistantSeq}-${n}`}>
              {n}
            </a>
          ))}{" "}
        </span>
      ))}
    </p>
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
  const inferred = [...report.verdict, ...report.sections.flatMap((s) => s.sentences)].some(
    (s) => s.inference,
  );
  const conflicting = report.table.some((row) => row.cells.some((c) => c.alternatives?.length));
  return (
    <div className={styles.research}>
      {run.intro ? (
        <p className={styles.resultsNote}>{addressed(name, RESEARCH_COPY.researched(run.intro))}</p>
      ) : null}
      {run.steps.sources.length > 0 ? (
        <details className={styles.researchDetails}>
          <summary>
            {RESEARCH_COPY.steps(run.steps.queries.length, run.steps.sources.length)}
          </summary>
          <ResearchSteps queries={run.steps.queries} sources={run.steps.sources} />
        </details>
      ) : null}
      {report.verdict.length > 0 ? (
        <Paragraph sentences={report.verdict} run={run} report={report} lead />
      ) : (
        <p className={styles.researchVerdict}>{RESEARCH_COPY.noVerdict}</p>
      )}
      {report.sections.map((section) => (
        <section key={section.title}>
          {section.title ? <h4 className={styles.researchHeading}>{section.title}</h4> : null}
          <Paragraph sentences={section.sentences} run={run} report={report} />
        </section>
      ))}
      {report.table.length > 0 ? (
        <section aria-label={RESEARCH_COPY.table}>
          <h4 className={styles.researchHeading}>{RESEARCH_COPY.table}</h4>
          <div className={styles.researchScroll}>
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
                    {run.entities.map((entity) => {
                      const cell = row.cells.find((c) => c.entity === entity);
                      return (
                        <td key={entity}>
                          {cell?.value ?? "—"}
                          {cell?.alternatives?.length ? (
                            <span className={styles.researchOther}>
                              {RESEARCH_COPY.otherValue(cell.alternatives.join(", "))}
                            </span>
                          ) : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {conflicting ? <p className={styles.resultsNote}>{RESEARCH_COPY.conflictNote}</p> : null}
        </section>
      ) : null}
      <Suspense fallback={null}>
        <CatalogMatches entities={run.entities} />
      </Suspense>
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
      <details className={styles.researchDetails}>
        <summary>
          {RESEARCH_COPY.sources} ({report.sources.length})
        </summary>
        <ol className={styles.researchSources}>
          {report.sources.map((source, index) => (
            <li key={source.id} id={`kaynak-${run.assistantSeq}-${index + 1}`}>
              <span className={styles.researchSourceNumber}>{index + 1}</span>
              <span>
                <a href={source.url} target="_blank" rel="nofollow noopener noreferrer">
                  {source.title || source.domain}
                </a>
                <span className={styles.researchSourceMeta}>
                  {source.domain} · {RESEARCH_COPY.tier[source.tier]}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </details>
      <p className={styles.resultsNote}>
        {inferred ? `✦ ${RESEARCH_COPY.inferenceLegend} ` : ""}
        {RESEARCH_COPY.note}
      </p>
    </div>
  );
}

/** Bir asistan mesajının altındaki araştırma bloğu. */
export function ChatResearch({
  run,
  name,
  conversationId,
}: {
  run: ResearchRunView;
  name: string | null;
  conversationId: string;
}) {
  if (run.status === "queued" || run.status === "running") {
    // Sonraki mesaj yazılmış olsa da koşu kendi yerinde tamamlanır.
    return <ResearchLive conversationId={conversationId} seq={run.assistantSeq} name={name} />;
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
