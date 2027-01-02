import { isChatShareEnabled, isShareToken, loadSharedConversation } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { Container } from "@arilla/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SavedProductsProvider } from "../../../favorites/saved-products.tsx";
import { verifySession } from "../../../lib/dal.ts";
import { SubpageShell } from "../../../public-site-shell.tsx";
import { CHAT_SHARE_COPY as COPY } from "../../../sohbet/share-copy.ts";
import styles from "../../../sohbet/sohbet.module.css";
import { SharedThread } from "./shared-thread.tsx";

/**
 * Herkese acik, salt okunur paylasilan sohbet (karar 0256). Anahtar yetkidir: tahmin edilemez,
 * geri alinabilir, indekslenmez ve onbellege alinmaz (iptal anlik gecerli olmali). Bayrak kapaliysa,
 * anahtar gecersizse, iptal edildiyse ya da sohbet silindiyse (90 gun) 404 - varligi sizdirilmaz.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: COPY.pageTitle,
  // Sohbet metni basliga/onizlemeye girmez; her sayfa icin genel baslik.
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default async function SharedChatPage({ params }: { params: Promise<{ token: string }> }) {
  if (!isChatShareEnabled()) notFound();
  const { token } = await params;
  if (!isShareToken(token)) notFound();
  const view = await loadSharedConversation(getDatabase(), token);
  if (!view) notFound();
  const user = await verifySession();

  return (
    <SubpageShell>
      <Container size="wide">
        <div className={styles.chat}>
          <h1 className={styles.resultsHeading}>{COPY.pageTitle}</h1>
          <p className={styles.resultsNote}>{COPY.pageIntro}</p>
          <SavedProductsProvider signedIn={Boolean(user)}>
            <SharedThread messages={view.messages} />
          </SavedProductsProvider>
          <p className={styles.resultsNote}>
            <a className={styles.seeAll} href="/">
              {COPY.pageOpenHome}
            </a>
          </p>
        </div>
      </Container>
    </SubpageShell>
  );
}
