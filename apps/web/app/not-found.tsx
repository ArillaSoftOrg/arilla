import { NOT_FOUND_COPY } from "@arilla/core/not-found-copy";
import type { Metadata } from "next";
import { HOME_COPY } from "./home-copy.ts";
import { NotFoundRecoveryActions } from "./not-found-recovery-actions-client.tsx";
import { SubpageShell } from "./public-site-shell.tsx";
import { SITE_BRAND } from "./site-config.ts";
import styles from "./system-state.module.css";

export const metadata: Metadata = {
  title: `Sayfa bulunamadı – ${SITE_BRAND}`,
  robots: { index: false },
};

/**
 * Kok 404: eslesmeyen URL'ler (`[...link]` catch-all'in `notFound()`'u
 * dahil) ve `notFound()` cagiran segmentler (`/urun/[slug]`, ...). Kok
 * layout'un icinde, segment layout'larinin yerine cizilir - bu yuzden public
 * kabugu (header + tek `<main>` + footer) burada kendisi kurar.
 *
 * Linkler yalnizca var olan route'lara: `/ara` sorgusuz anlamsiz oldugu icin
 * arama ana sayfadan baslatilir.
 */
export default function NotFound() {
  return (
    <SubpageShell>
      <div className={styles.page}>
        <section className={styles.notFoundHero} aria-labelledby="not-found-title">
          <div className={styles.notFoundMark} aria-hidden="true">
            <span />
            <span />
          </div>
          <p className={styles.code}>{NOT_FOUND_COPY.eyebrow}</p>
          <div className={styles.text}>
            <h1 id="not-found-title" className={styles.title}>
              {NOT_FOUND_COPY.title}
            </h1>
            <p className={styles.body}>{NOT_FOUND_COPY.body}</p>
          </div>
          <NotFoundRecoveryActions
            homeHref="/"
            homeLabel={NOT_FOUND_COPY.homeAction}
            backLabel={NOT_FOUND_COPY.backAction}
            links={[
              { href: "/trendler", label: HOME_COPY.navTrends },
              { href: "/kesfet", label: HOME_COPY.navDiscover },
            ]}
          />
          <p className={styles.hint}>{NOT_FOUND_COPY.hint}</p>
        </section>
      </div>
    </SubpageShell>
  );
}
