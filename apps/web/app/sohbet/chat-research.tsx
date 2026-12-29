import { displayTitleMap, findResearchProducts, type ResearchRunView } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { ProductCard } from "@arilla/ui";
import { Suspense } from "react";
import { cardPriceProps } from "../lib/search/search-results.tsx";
import { RESEARCH_COPY } from "./research-copy.ts";
import { ResearchLive } from "./research-live.tsx";
import {
  comparisonRows,
  purchaseNotes,
  ReportText,
  ResearchSources,
  sourceEntries,
} from "./research-report.tsx";
import { ResearchSteps } from "./research-steps.tsx";
import styles from "./sohbet.module.css";

type Report = NonNullable<ResearchRunView["report"]>;
/** Fiyat ve ürün yalnız katalogdan; her gösterimde güncel okunur. */
async function CatalogMatches({
  entities,
  budgetMax,
}: {
  entities: readonly string[];
  budgetMax: number | null;
}) {
  const matches = await Promise.all(
    entities.map(async (entity) => ({
      entity,
      items: await findResearchProducts(getDatabase(), entity, 2, budgetMax).catch(() => []),
    })),
  );
  const items = [
    ...new Map(matches.flatMap((m) => m.items).map((item) => [item.productId, item])).values(),
  ];
  // Bütçeyle boş kalan model gerçekten yok mu, yoksa yalnız bütçenin üstünde mi?
  const empty = await Promise.all(
    matches
      .filter((m) => m.items.length === 0)
      .map(async ({ entity }) => ({
        entity,
        overBudget:
          budgetMax !== null &&
          (await findResearchProducts(getDatabase(), entity, 1).catch(() => [])).length > 0,
      })),
  );
  const notes = purchaseNotes(
    entities,
    empty.filter((m) => !m.overBudget).map((m) => m.entity),
    empty.filter((m) => m.overBudget).map((m) => m.entity),
  );
  if (items.length === 0 && notes.length === 0) return null;
  const titles = displayTitleMap(items);
  return (
    <section className={styles.researchSection}>
      {items.length > 0 ? (
        <>
          <h4 className={styles.researchHeading}>{RESEARCH_COPY.purchase}</h4>
          <ul className={styles.researchCards}>
            {items.map((item) => (
              <li key={item.productId}>
                <ProductCard
                  href={`/urun/${item.slug}`}
                  title={item.title}
                  displayTitle={titles.get(item.productId)}
                  imageUrl={item.primaryImageUrl}
                  brand={item.brandName}
                  imageLoading="lazy"
                  imageSizes="152px"
                  quiet
                  {...cardPriceProps(item, { merchantOnlySource: true })}
                />
                {/* Yenilenmiş/teşhir ürün sıfır gibi sunulmaz. */}
                {item.condition ? <p className={styles.resultsNote}>{item.condition}</p> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {notes.map((note) => (
        <p key={note} className={styles.resultsNote}>
          {note}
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

function ReportView({ run, report }: { run: ResearchRunView; report: Report }) {
  const rows = comparisonRows(report.table, run.entities.length);
  const conflicting = rows.some((row) => row.cells.some((c) => c.alternatives?.length));
  return (
    <div className={styles.research}>
      {run.steps.sources.length > 0 ? (
        <details className={styles.researchDetails}>
          <summary>
            {RESEARCH_COPY.steps(run.steps.queries.length, run.steps.sources.length)}
          </summary>
          <ResearchSteps queries={run.steps.queries} sources={run.steps.sources} />
        </details>
      ) : null}
      <div className={styles.copySource} data-copy-source="">
        <ReportText
          report={report}
          between={
            // Karar 0344: araştırma, ürün göstermenin soruya yaramadığına karar verdiyse katalog aranmaz.
            report.showProducts === false ? null : (
              <Suspense fallback={null}>
                <CatalogMatches
                  entities={run.entities}
                  budgetMax={run.constraints?.budgetMax ?? null}
                />
              </Suspense>
            )
          }
        />
      </div>
      {rows.length > 0 ? (
        <section className={styles.researchSection} aria-label={RESEARCH_COPY.table}>
          <h4 className={styles.researchHeading}>{RESEARCH_COPY.table}</h4>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: klavyeyle yatay kaydirma */}
          <div className={styles.researchScroll} tabIndex={0}>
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
                {rows.map((row) => (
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
      <ResearchSources entries={sourceEntries(report, run.claims)} />
    </div>
  );
}

/** Bir asistan mesajının altındaki araştırma bloğu. */
export function ChatResearch({
  run,
  conversationId,
  standalone = false,
}: {
  run: ResearchRunView;
  conversationId: string;
  /** Karar 0344: mesajın altında ürün araması yok; atlanan koşu sessiz kalmaz. */
  standalone?: boolean;
}) {
  if (run.status === "queued" || run.status === "running") {
    // Sonraki mesaj yazılmış olsa da koşu kendi yerinde tamamlanır.
    return <ResearchLive conversationId={conversationId} seq={run.assistantSeq} />;
  }
  // Yalnız eski koşular: soru artık sohbet mesajı olarak sorulur (karar 0275).
  if (run.status === "clarify" && run.clarify) {
    return <p className={styles.researchLead}>{run.clarify}</p>;
  }
  if (run.status === "cancelled" && run.failure === "user") {
    return <p className={styles.resultsNote}>{RESEARCH_COPY.stopped}</p>;
  }
  // Gizlilik süzgeci durdurduysa sessiz kalınmaz; diğer "atlandı" nedenleri (gerek yok) gizli kalır.
  if (run.status === "skipped" && run.failure === "ineligible_question") {
    return <p className={styles.resultsNote}>{RESEARCH_COPY.privacySkipped}</p>;
  }
  if (run.status === "failed" || (run.status === "skipped" && standalone)) {
    return (
      <p className={styles.resultsNote}>
        {RESEARCH_COPY.failures[run.failure ?? ""] ?? RESEARCH_COPY.failed}
      </p>
    );
  }
  return run.status === "done" && run.report ? <ReportView run={run} report={run.report} /> : null;
}
