import { RESEARCH_COPY } from "./research-copy.ts";
import styles from "./sohbet.module.css";

export interface ResearchSource {
  domain: string;
  title: string;
  tier: string;
}

/**
 * Gerçekten yapılan aramalar ve okunan kaynaklar, gruplu (karar 0273). Sunucuda (tamamlanmış koşu)
 * ve istemcide (süren koşu) aynı çıktı; durumu yoktur.
 */
export function ResearchSteps({
  queries,
  sources,
}: {
  queries: readonly string[];
  sources: readonly ResearchSource[];
}) {
  // Aynı alan adından birkaç sayfa tek etikette toplanır.
  const domains = new Map<string, { count: number; tier: string; title: string }>();
  for (const source of sources) {
    const known = domains.get(source.domain);
    domains.set(source.domain, {
      count: (known?.count ?? 0) + 1,
      tier: source.tier,
      title: known?.title ?? source.title,
    });
  }
  return (
    <div className={styles.researchSteps}>
      {queries.length > 0 ? (
        <section>
          <p className={styles.researchStepsLabel}>{RESEARCH_COPY.searched(queries.length)}</p>
          <ul className={styles.researchQueries}>
            {queries.map((query) => (
              <li key={query}>{query}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {sources.length > 0 ? (
        <section>
          <p className={styles.researchStepsLabel}>{RESEARCH_COPY.read(sources.length)}</p>
          <ul className={styles.researchChips}>
            {[...domains].map(([domain, info]) => (
              <li key={domain} title={info.title} data-tier={info.tier}>
                {domain}
                {info.count > 1 ? ` ×${info.count}` : ""}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
