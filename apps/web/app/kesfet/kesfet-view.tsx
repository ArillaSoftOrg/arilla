import { type DiscoveryItem, EmptyState, Section } from "@arilla/ui";
import { HOME_COPY } from "../home-copy.ts";
import { HomeSectionHeading } from "../home-section-heading.tsx";
import actions from "../public-actions.module.css";
import { dedupeDiscoveryItems } from "./dedupe-discovery.ts";
import { DiscoverGrid } from "./discover-grid.tsx";
import styles from "./kesfet.module.css";

export function KesfetView({
  curated: curatedInput,
  organic: organicInput,
  showcase = [],
}: {
  curated: readonly DiscoveryItem[];
  organic: readonly DiscoveryItem[];
  /** Günün seçimi boşken ana sayfayla aynı katalog vitrini; seçilmiş/kullanıcı keşfi olarak etiketlenmez. */
  showcase?: readonly DiscoveryItem[];
}) {
  const { curated, organic } = dedupeDiscoveryItems(curatedInput, organicInput);
  if (curated.length === 0 && organic.length === 0 && showcase.length > 0) {
    return (
      <div className={styles.page}>
        <Section aria-labelledby="kesfet-baslik">
          <HomeSectionHeading
            id="kesfet-baslik"
            level={1}
            title={HOME_COPY.navDiscover}
            description={HOME_COPY.kesfetDescription}
          />
          <DiscoverGrid items={showcase} labelledBy="kesfet-baslik" />
        </Section>
      </div>
    );
  }
  if (curated.length === 0 && organic.length === 0) {
    return (
      <Section className={styles.page} aria-labelledby="kesfet-baslik">
        <HomeSectionHeading
          id="kesfet-baslik"
          level={1}
          title={HOME_COPY.kesfetCuratedTitle}
          description={HOME_COPY.kesfetDescription}
        />
        <EmptyState
          title={HOME_COPY.kesfetEmptyTitle}
          description={HOME_COPY.kesfetEmptyDescription}
          action={
            <div className={actions.actions}>
              <a href="/" className={actions.primary}>
                {HOME_COPY.kesfetEmptyAction}
              </a>
            </div>
          }
          className={styles.empty}
        />
      </Section>
    );
  }

  return (
    <div className={styles.page}>
      <Section aria-labelledby="kesfet-baslik">
        {/* Secilmis icerik yoksa "Bugün öne çıkanlar" basligi altinda bos
            bir izgara kalmasin; sayfa basligi notr "Keşfet" olur. */}
        <HomeSectionHeading
          id="kesfet-baslik"
          level={1}
          title={curated.length > 0 ? HOME_COPY.kesfetCuratedTitle : HOME_COPY.navDiscover}
          description={HOME_COPY.kesfetDescription}
        />
        {curated.length > 0 ? <DiscoverGrid items={curated} labelledBy="kesfet-baslik" /> : null}
      </Section>

      {organic.length > 0 ? (
        <Section aria-labelledby="kesfet-organik-baslik">
          <HomeSectionHeading id="kesfet-organik-baslik" title={HOME_COPY.kesfetOrganicTitle} />
          <DiscoverGrid items={organic} labelledBy="kesfet-organik-baslik" />
        </Section>
      ) : null}
    </div>
  );
}
