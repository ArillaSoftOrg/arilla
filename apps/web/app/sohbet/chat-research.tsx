import {
  findResearchProducts,
  findResearchSimilar,
  loadResearchProducts,
  type ResearchRunView,
} from "@arilla/core";
import { standaloneResearchNote } from "@arilla/core/chat-message-plan";
import { getDatabase } from "@arilla/db";
import { ProductCard } from "@arilla/ui";
import { type ReactNode, Suspense } from "react";
import { cardTitles } from "../lib/card-titles.ts";
import { cardPriceProps } from "../lib/search/search-results.tsx";
import { AfterReveal, ChatMarkdown } from "./chat-markdown.tsx";
import { RESEARCH_COPY } from "./research-copy.ts";
import { ResearchLive } from "./research-live.tsx";
import {
  catalogLookups,
  comparisonRows,
  purchaseNotes,
  ReportText,
  ResearchSources,
  sourceEntries,
} from "./research-report.tsx";
import { ResearchSteps } from "./research-steps.tsx";
import styles from "./sohbet.module.css";

type Report = NonNullable<ResearchRunView["report"]>;

/** Gösterim anındaki model araması kartları en çok bu kadar bekletir. */
const LOOKUP_MS = 5_000;

/** Yetişmeyen ya da hata veren arama `null` döner. */
function withinLookup<T>(search: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), LOOKUP_MS);
  });
  return Promise.race([search.catch(() => null), limit]).finally(() => clearTimeout(timer));
}

/** Fiyat ve ürün yalnız katalogdan; her gösterimde güncel okunur. */
async function CatalogMatches({
  entities,
  budgetMax,
  type,
  products = {},
  instead = null,
  similarFor = null,
}: {
  entities: readonly string[];
  budgetMax: number | null;
  /** Turun ürün türü: aynı adı taşıyan başka tür ürün (oyuncak) kart olmaz. */
  type: string | null;
  /** Karar 0348: koşuda eşleşen katalog kimlikleri (`catalogLookups`). */
  products?: ResearchRunView["products"];
  /** Hiçbir model katalogda yoksa gösterilecek içerik. */
  instead?: ReactNode;
  /** Karar 0414: aranan model katalogda yoksa ve `instead` da yoksa, araştırmanın özellikleriyle yakın ürünler. */
  similarFor?: ResearchRunView | null;
}) {
  const lookups = await Promise.all(
    catalogLookups(entities, products).map(async ({ entity, ids }) => ({
      entity,
      items: await (ids
        ? loadResearchProducts(getDatabase(), ids, budgetMax).catch(() => [])
        : withinLookup(findResearchProducts(getDatabase(), entity, 2, budgetMax, type))),
    })),
  );
  // Yetişmeyen arama "katalogda yok" demek değildir; o model için bir şey söylenmez.
  const matches = lookups.flatMap(({ entity, items }) => (items ? [{ entity, items }] : []));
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
          ((await withinLookup(findResearchProducts(getDatabase(), entity, 1, null, type))) ?? [])
            .length > 0,
      })),
  );
  const notes = purchaseNotes(
    entities,
    empty.filter((m) => !m.overBudget).map((m) => m.entity),
    empty.filter((m) => m.overBudget).map((m) => m.entity),
  );
  if (items.length === 0 && instead) return instead;
  const similar =
    items.length === 0 && similarFor
      ? await findResearchSimilar(getDatabase(), similarFor).catch(() => [])
      : [];
  if (items.length === 0 && similar.length === 0 && notes.length === 0) return null;
  const titles = cardTitles([...items, ...similar]);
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
      {similar.length > 0 ? (
        <>
          <h4 className={styles.researchHeading}>{RESEARCH_COPY.similarHeading}</h4>
          <ul className={styles.researchCards}>
            {similar.map((item) => (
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

function ResearchStepDetails({ run }: { run: ResearchRunView }) {
  if (run.steps.sources.length === 0) return null;
  return (
    <details className={styles.researchDetails}>
      <summary>{RESEARCH_COPY.steps(run.steps.queries.length, run.steps.sources.length)}</summary>
      <ResearchSteps queries={run.steps.queries} sources={run.steps.sources} />
    </details>
  );
}

function ComparisonTable({ run, report }: { run: ResearchRunView; report: Report }) {
  const rows = comparisonRows(report.table, run.entities.length);
  const conflicting = rows.some((row) => row.cells.some((c) => c.alternatives?.length));
  if (rows.length === 0) return null;
  return (
    <>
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
    </>
  );
}

/** Eski koşular (karar 0348 öncesi): bölümlü rapor. */
function ReportView({ run, report }: { run: ResearchRunView; report: Report }) {
  return (
    <div className={styles.research}>
      <ResearchStepDetails run={run} />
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
                  type={run.constraints?.category ?? null}
                />
              </Suspense>
            )
          }
        />
      </div>
      {comparisonRows(report.table, run.entities.length).length > 0 ? (
        <section className={styles.researchSection} aria-label={RESEARCH_COPY.table}>
          <h4 className={styles.researchHeading}>{RESEARCH_COPY.table}</h4>
          <ComparisonTable run={run} report={report} />
        </section>
      ) : null}
      <ResearchSources entries={sourceEntries(report, run.claims)} />
    </div>
  );
}

/**
 * Karar 0348: tek yanıt. Metin, yayımlanan bölümlerin birebir kendisidir (süren görünümle aynı
 * bileşen ve sıra; bitince değişmez, yeniden oynamaz). Kartlar metin bitince, ayrıntı en sonda.
 */
function ResearchAnswer({ run, instead }: { run: ResearchRunView; instead: ReactNode }) {
  const report = run.report;
  const stopped = run.status === "cancelled";
  return (
    <div className={styles.research}>
      <div className={styles.copySource} data-copy-source="">
        {run.texts.map((text) => (
          <ChatMarkdown key={text} text={text} />
        ))}
        {stopped ? (
          <ChatMarkdown text={RESEARCH_COPY.stopped} />
        ) : run.status === "failed" || report?.partial ? (
          <ChatMarkdown text={RESEARCH_COPY.rest} />
        ) : null}
      </div>
      <AfterReveal>
        {/* Karar 0344: araştırma, ürün göstermenin soruya yaramadığına karar verdiyse kart çizilmez. */}
        {report?.showProducts === false ? null : (
          <Suspense fallback={null}>
            <CatalogMatches
              entities={run.entities}
              budgetMax={run.constraints?.budgetMax ?? null}
              type={run.constraints?.category ?? null}
              products={run.products}
              instead={instead}
              similarFor={run}
            />
          </Suspense>
        )}
        {report && comparisonRows(report.table, run.entities.length).length > 0 ? (
          <details className={styles.researchDetails}>
            <summary>{RESEARCH_COPY.table}</summary>
            <ComparisonTable run={run} report={report} />
          </details>
        ) : null}
        <ResearchStepDetails run={run} />
        {report ? <ResearchSources entries={sourceEntries(report, run.claims)} /> : null}
      </AfterReveal>
    </div>
  );
}

function hasConditions({ constraints }: ResearchRunView): boolean {
  if (!constraints) return false;
  const { budgetMin, budgetMax, brands, requirements } = constraints;
  return budgetMin !== null || budgetMax !== null || brands.length > 0 || requirements.length > 0;
}

/** Bir asistan mesajının altındaki araştırma bloğu. */
export function ChatResearch({
  run,
  conversationId,
  standalone = false,
  instead = null,
}: {
  run: ResearchRunView;
  conversationId: string;
  /** Karar 0344: mesajın altında ürün araması yok; atlanan ya da başarısız koşu sessiz kalmaz. */
  standalone?: boolean;
  /** Araştırılan modellerin hiçbiri katalogda yoksa gösterilecek arama sonucu. */
  instead?: ReactNode;
}) {
  if (run.status === "queued" || run.status === "running") {
    // Sonraki mesaj yazılmış olsa da koşu kendi yerinde tamamlanır.
    return (
      <ResearchLive
        conversationId={conversationId}
        seq={run.assistantSeq}
        initialTexts={run.texts}
      />
    );
  }
  if (run.texts.length > 0) return <ResearchAnswer run={run} instead={instead} />;
  // Yalnız eski koşular: soru artık sohbet mesajı olarak sorulur (karar 0275).
  if (run.status === "clarify" && run.clarify) {
    return <p className={styles.researchLead}>{run.clarify}</p>;
  }
  if (run.status === "cancelled" && run.failure === "user") {
    return <p className={styles.resultsNote}>{RESEARCH_COPY.stopped}</p>;
  }
  // Gizlilik süzgeci durdurduysa sessiz kalınmaz; diğer "atlandı" nedenleri (gerek yok) gizli kalır.
  if (standaloneResearchNote(run) === "privacy") {
    return <p className={styles.resultsNote}>{RESEARCH_COPY.privacySkipped}</p>;
  }
  if (standalone && standaloneResearchNote(run) === "skipped") {
    return <p className={styles.resultsNote}>{RESEARCH_COPY.skippedNoResults}</p>;
  }
  // Metinsiz BAŞARISIZLIK: `chat-thread` katalog aramasını kendi açıklamasıyla çizer. Atlanan koşu (gerek yok /
  // sorgu çıkmadı) başarısızlık değildir ve not almaz (karar 0413; mobil ile aynı: `standaloneResearchNote`).
  if (standalone && standaloneResearchNote(run) === "failed") {
    return (
      <p className={styles.resultsNote}>
        {run.failure === "no_models" && hasConditions(run)
          ? RESEARCH_COPY.noModelsForConditions
          : (RESEARCH_COPY.failures[run.failure ?? ""] ?? RESEARCH_COPY.failed)}
      </p>
    );
  }
  return run.status === "done" && run.report ? <ReportView run={run} report={run.report} /> : null;
}
