import {
  FOREIGN_SCOPE,
  getPriceDropOverview,
  isAliExpressImageVariantsEnabled,
  type PriceDropSection,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { CategoryIcon, EmptyState, ScrollRow } from "@arilla/ui";
import type { Metadata } from "next";
import { unstable_cache } from "next/cache";
import { SavedProductsProvider } from "../favorites/saved-products.tsx";
import { requireProductAccess } from "../lib/dal.ts";
import actions from "../public-actions.module.css";
import { SITE_BRAND } from "../site-config.ts";
import { DropCard } from "./cards.tsx";
import { PRICE_DROP_COPY } from "./copy.ts";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: `${PRICE_DROP_COPY.title} – ${SITE_BRAND}`,
  description: PRICE_DROP_COPY.description,
  alternates: { canonical: "/fiyati-dusenler" },
};

/** Request time data: the page is not prerendered, the query result is cached for 15 minutes. */
export const dynamic = "force-dynamic";

const loadOverview = unstable_cache(
  () => getPriceDropOverview(getDatabase()),
  ["price-drop-overview"],
  { revalidate: 900 },
);

function Section({
  section,
  note,
  aliexpressVariants,
}: {
  section: PriceDropSection;
  note?: string;
  aliexpressVariants: boolean;
}) {
  const headingId = `dusus-${section.key}`;
  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <header className={styles.sectionHeader}>
        <CategoryIcon name={section.key} className={styles.sectionIcon} />
        <div className={styles.sectionText}>
          <h2 id={headingId} className={styles.sectionTitle}>
            {section.label}
            <span className={styles.count}>{PRICE_DROP_COPY.count(section.count)}</span>
          </h2>
          <p className={styles.stats}>
            {PRICE_DROP_COPY.stats(section.averagePercent, section.maxPercent)}
          </p>
          {note ? <p className={styles.stats}>{note}</p> : null}
        </div>
        <a href={`/fiyati-dusenler/${section.key}`} className={styles.viewAll}>
          {PRICE_DROP_COPY.viewAll(section.count)} →
        </a>
      </header>
      <ScrollRow
        label={section.label}
        previousLabel={PRICE_DROP_COPY.previous}
        nextLabel={PRICE_DROP_COPY.next}
      >
        {section.items.map((item) => (
          <DropCard key={item.productId} item={item} aliexpressVariants={aliexpressVariants} />
        ))}
      </ScrollRow>
    </section>
  );
}

export default async function PriceDropsPage() {
  const user = await requireProductAccess();
  const { today, sections, foreign } = await loadOverview();
  const aliexpressVariants = isAliExpressImageVariantsEnabled();
  const empty = today.length === 0 && sections.length === 0 && !foreign;

  return (
    <SavedProductsProvider signedIn={Boolean(user)}>
      <div className={styles.page}>
        <header className={styles.intro}>
          <h1 className={styles.title}>{PRICE_DROP_COPY.title}</h1>
          <p className={styles.lead}>{PRICE_DROP_COPY.lead}</p>
        </header>

        {empty ? (
          <EmptyState
            headingLevel={2}
            title={PRICE_DROP_COPY.emptyTitle}
            description={PRICE_DROP_COPY.emptyBody}
            action={
              <a href="/" className={actions.primary}>
                {PRICE_DROP_COPY.emptyAction}
              </a>
            }
          />
        ) : null}

        {today.length > 0 ? (
          <section className={styles.section} aria-labelledby="dusus-bugun">
            <h2 id="dusus-bugun" className={styles.sectionTitle}>
              {PRICE_DROP_COPY.today}
            </h2>
            <ScrollRow
              label={PRICE_DROP_COPY.today}
              previousLabel={PRICE_DROP_COPY.previous}
              nextLabel={PRICE_DROP_COPY.next}
            >
              {today.map((item) => (
                <DropCard
                  key={item.productId}
                  item={item}
                  aliexpressVariants={aliexpressVariants}
                />
              ))}
            </ScrollRow>
          </section>
        ) : null}

        {sections.map((section) => (
          <Section key={section.key} section={section} aliexpressVariants={aliexpressVariants} />
        ))}

        {foreign ? (
          <Section
            section={{ ...foreign, label: FOREIGN_SCOPE.label }}
            note={PRICE_DROP_COPY.foreignNote}
            aliexpressVariants={aliexpressVariants}
          />
        ) : null}
      </div>
    </SavedProductsProvider>
  );
}
