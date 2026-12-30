import { Section } from "@arilla/ui";
import { TrendFeatureCard, TrendPlainCard } from "./editorial-cards.tsx";
import layout from "./showcase-section.module.css";
import { type TrendThemeView, trendEyebrow } from "./trend-page-model.ts";
import styles from "./trendler-editorial.module.css";

/**
 * Tematik vitrin (karar 0359). Yerleşim yalnız kart sayısına göre değişir: 1 = başlık solda, geniş
 * editoryal kart sağda (satır dolar); 2 = geniş/dar asimetrik ikili; 3 = bir büyük, iki küçük;
 * 4 = dörtlü ızgara. Başlık ve kart tipografisi sayfanın ortak stillerinden gelir.
 */
export function ShowcaseSection({
  showcase,
  labels,
}: {
  showcase: TrendThemeView;
  labels: Readonly<Record<string, string>>;
}) {
  const headingId = `trend-tema-${showcase.key}-baslik`;
  const count = showcase.trends.length;
  return (
    <Section
      spacing="none"
      id={`trend-tema-${showcase.key}`}
      aria-labelledby={headingId}
      className={`${styles.themeSection} ${layout.showcase}`}
      data-count={count}
    >
      <div className={styles.sectionHead}>
        <h2 id={headingId} className={styles.sectionTitle}>
          {showcase.label}
        </h2>
        {showcase.description ? (
          <p className={styles.sectionDescription}>{showcase.description}</p>
        ) : null}
      </div>
      <ul
        // biome-ignore lint/a11y/noRedundantRoles: list-style:none WebKit'te liste rolunu dusurur.
        role="list"
        className={layout.grid}
        aria-labelledby={headingId}
      >
        {showcase.trends.map((trend) => (
          <li key={trend.id} className={layout.item}>
            {count === 1 ? (
              <TrendFeatureCard
                cta
                trend={trend}
                eyebrow={trendEyebrow(trend, showcase.key, labels)}
              />
            ) : (
              <TrendPlainCard trend={trend} eyebrow={trendEyebrow(trend, showcase.key, labels)} />
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}
