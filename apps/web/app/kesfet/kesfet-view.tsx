import { type DiscoveryItem, EmptyState, Section } from "@arilla/ui";
import { HOME_COPY } from "../home-copy.ts";
import { HomeSectionHeading } from "../home-section-heading.tsx";
import actions from "../public-actions.module.css";
import { dedupeDiscoveryItems } from "./dedupe-discovery.ts";
import { DiscoverGrid } from "./discover-grid.tsx";
import styles from "./kesfet.module.css";
import { KesfetViewRestore } from "./kesfet-view-restore.tsx";

export function KesfetView({
  personal = [],
  curated: curatedInput,
  organic: organicInput,
}: {
  personal?: readonly DiscoveryItem[];
  curated: readonly DiscoveryItem[];
  organic: readonly DiscoveryItem[];
}) {
  const personalIds = new Set(personal.map((item) => item.id));
  const deduped = dedupeDiscoveryItems(curatedInput, organicInput);
  // "Senin icin" bolumundeki urun asagida ikinci kez gosterilmez.
  const curated = deduped.curated.filter((item) => !personalIds.has(item.id));
  const organic = deduped.organic.filter((item) => !personalIds.has(item.id));
  if (personal.length === 0 && curated.length === 0 && organic.length === 0) {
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
    <div className={styles.page} data-kesfet-page="">
      {personal.length > 0 ? (
        <Section aria-labelledby="kesfet-kisisel-baslik">
          <HomeSectionHeading
            id="kesfet-kisisel-baslik"
            level={1}
            title={HOME_COPY.kesfetPersonalTitle}
            description={HOME_COPY.kesfetPersonalDescription}
          />
          <DiscoverGrid items={personal} labelledBy="kesfet-kisisel-baslik" />
        </Section>
      ) : null}
      {curated.length > 0 || personal.length === 0 ? (
        <Section aria-labelledby="kesfet-baslik">
          {/* Secilmis icerik yoksa "Bugün öne çıkanlar" basligi altinda bos
            bir izgara kalmasin; sayfa basligi notr "Keşfet" olur. */}
          <HomeSectionHeading
            id="kesfet-baslik"
            level={personal.length > 0 ? 2 : 1}
            title={curated.length > 0 ? HOME_COPY.kesfetCuratedTitle : HOME_COPY.navDiscover}
            description={HOME_COPY.kesfetDescription}
          />
          {curated.length > 0 ? <DiscoverGrid items={curated} labelledBy="kesfet-baslik" /> : null}
        </Section>
      ) : null}

      {organic.length > 0 ? (
        <Section aria-labelledby="kesfet-organik-baslik">
          <HomeSectionHeading id="kesfet-organik-baslik" title={HOME_COPY.kesfetOrganicTitle} />
          <DiscoverGrid items={organic} labelledBy="kesfet-organik-baslik" />
        </Section>
      ) : null}
      {/* En sonda: ızgaraların yerleşim efektlerinden sonra çalışır (bkz. bileşen). */}
      <KesfetViewRestore />
    </div>
  );
}
