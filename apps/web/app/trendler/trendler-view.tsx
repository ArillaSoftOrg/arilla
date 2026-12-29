import type { PublicTrendTaxonomy, TrendSummary } from "@arilla/core";
import { EmptyState, Section } from "@arilla/ui";
import { HomeSectionHeading } from "../home-section-heading.tsx";
import actions from "../public-actions.module.css";
import { AllCollections } from "./all-collections.tsx";
import { TrendCompactCard, TrendFeatureCard, TrendPlainCard } from "./editorial-cards.tsx";
import { TREND_COPY } from "./trend-copy.ts";
import {
  buildTrendsPageModel,
  magazineLayout,
  type TrendThemeView,
  trendEyebrow,
} from "./trend-page-model.ts";
import { TrendTabs } from "./trend-tabs.tsx";
import trendler from "./trendler.module.css";
import styles from "./trendler-editorial.module.css";

/**
 * Bir sekmenin dergi yerlesimi: ilk koleksiyon buyuk yatay kart, kalanlar asimetrik izgarada
 * (masaustunde genis + dar satir, ardindan uc esit kart; dongu). Sira `sort_order`.
 */
function EditorialPanel({
  tabKey,
  trends,
  labels,
  eagerFirst,
}: {
  tabKey: string;
  trends: readonly TrendSummary[];
  labels: Readonly<Record<string, string>>;
  eagerFirst: boolean;
}) {
  // Iki koleksiyonlu sekmede buyuk kart + yalniz kalan kart yerine iki kart dengeli bir satirdir.
  const lead = trends.length === 2 ? undefined : trends[0];
  const rest = lead ? trends.slice(1) : [...trends];
  if (rest.length === 0 && !lead) return null;
  const slots = magazineLayout(rest.length);
  return (
    <div className={styles.panelBody}>
      {lead ? (
        <TrendFeatureCard
          trend={lead}
          eyebrow={trendEyebrow(lead, tabKey, labels)}
          eager={eagerFirst}
        />
      ) : null}
      {rest.length > 0 ? (
        // biome-ignore lint/a11y/noRedundantRoles: list-style:none WebKit'te liste rolunu dusurur.
        <ul role="list" className={styles.magazine}>
          {rest.map((trend, index) => (
            <li
              key={trend.id}
              className={styles.magazineItem}
              data-slot={slots[index]?.slot}
              data-row-start={slots[index]?.rowStart ? "" : undefined}
            >
              <TrendPlainCard trend={trend} eyebrow={trendEyebrow(trend, tabKey, labels)} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ThemeSection({
  theme,
  labels,
}: {
  theme: TrendThemeView;
  labels: Readonly<Record<string, string>>;
}) {
  const headingId = `trend-tema-${theme.key}-baslik`;
  // Tek koleksiyon: iki sutunlu izgarada yarim bos kalmasin diye yatay editoryal kart (kapak solda).
  const solo = theme.trends.length === 1;
  return (
    <Section
      spacing="none"
      id={`trend-tema-${theme.key}`}
      aria-labelledby={headingId}
      className={styles.themeSection}
    >
      <div className={styles.sectionHead}>
        <h2 id={headingId} className={styles.sectionTitle}>
          {theme.label}
        </h2>
        {theme.description ? (
          <p className={styles.sectionDescription}>{theme.description}</p>
        ) : null}
      </div>
      <ul
        // biome-ignore lint/a11y/noRedundantRoles: list-style:none WebKit'te liste rolunu dusurur.
        role="list"
        className={styles.themeRail}
        data-solo={solo ? "" : undefined}
        aria-labelledby={headingId}
      >
        {theme.trends.map((trend) => (
          <li key={trend.id} className={styles.themeItem}>
            {solo ? (
              <TrendFeatureCard
                trend={trend}
                eyebrow={trendEyebrow(trend, theme.key, labels)}
                solo
              />
            ) : (
              <TrendPlainCard trend={trend} eyebrow={trendEyebrow(trend, theme.key, labels)} />
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

/**
 * `/trendler` (karar 0077, 0316): editoryal kesif alani. Ust kisimda konu sekmeleri (Öne Çıkanlar +
 * icerigi olan konular), altinda tema seritleri ve TUM koleksiyonlar (konusuz/genel olanlar dahil;
 * JS yokken de erisilebilir). Koleksiyon kartlarinda fiyat yok; urun fiyatlari detay sayfasinda.
 */
export function TrendlerView({
  trends,
  taxonomy,
}: {
  trends: readonly TrendSummary[];
  taxonomy: PublicTrendTaxonomy;
}) {
  if (trends.length === 0) {
    return (
      <Section className={trendler.page} aria-labelledby="trendler-baslik">
        <HomeSectionHeading
          id="trendler-baslik"
          level={1}
          title={TREND_COPY.pageTitle}
          description={TREND_COPY.pageDescription}
        />
        <EmptyState
          title={TREND_COPY.emptyTitle}
          description={TREND_COPY.emptyDescription}
          action={
            <div className={actions.actions}>
              <a href="/" className={actions.primary}>
                {TREND_COPY.emptyAction}
              </a>
            </div>
          }
          className={trendler.empty}
        />
      </Section>
    );
  }

  const model = buildTrendsPageModel(trends, taxonomy);

  return (
    <div className={styles.page}>
      <div className={styles.top}>
        <Section spacing="none" aria-labelledby="trendler-baslik" className={styles.intro}>
          <h1 id="trendler-baslik" className={styles.pageTitle}>
            {TREND_COPY.pageTitle}
          </h1>
          <p className={styles.pageDescription}>{TREND_COPY.pageDescription}</p>
        </Section>

        {model.tabs.length > 0 ? (
          <Section spacing="none" aria-label={TREND_COPY.navLabel}>
            <TrendTabs
              label={TREND_COPY.navLabel}
              aside={
                <a href="#trend-all" className={styles.allLink}>
                  {TREND_COPY.allLink}
                  <span className={styles.allLinkCount}>{model.all.length}</span>
                  <span aria-hidden="true" className={styles.arrow}>
                    →
                  </span>
                </a>
              }
              tabs={model.tabs.map((tab, index) => ({
                key: tab.key,
                label: tab.label ?? TREND_COPY.featured,
                panel: (
                  <EditorialPanel
                    tabKey={tab.key}
                    trends={tab.trends}
                    labels={model.labels}
                    eagerFirst={index === 0}
                  />
                ),
              }))}
            />
          </Section>
        ) : null}
      </div>

      {model.themes.map((theme) => (
        <ThemeSection key={theme.key} theme={theme} labels={model.labels} />
      ))}

      <Section
        spacing="none"
        id="trend-all"
        aria-labelledby="trend-all-baslik"
        className={styles.allSection}
      >
        <AllCollections
          className={styles.all}
          summary={
            <summary className={styles.allSummary}>
              <h2 id="trend-all-baslik" className={styles.allTitle}>
                {TREND_COPY.all} <span className={styles.allCount}>({model.all.length})</span>
              </h2>
              <span className={styles.allToggle} aria-hidden="true">
                {TREND_COPY.allShow}
              </span>
            </summary>
          }
        >
          {/* biome-ignore lint/a11y/noRedundantRoles: list-style:none WebKit'te liste rolunu dusurur. */}
          <ul role="list" className={styles.allGrid} aria-labelledby="trend-all-baslik">
            {model.all.map((trend) => (
              <li key={trend.id}>
                <TrendCompactCard trend={trend} />
              </li>
            ))}
          </ul>
        </AllCollections>
      </Section>
    </div>
  );
}
