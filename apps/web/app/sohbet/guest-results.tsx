import { decodeInputs, type GuestSearchRef } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { ChatResultGrid } from "./chat-results.tsx";
import { resolveGuestSearch, searchGuestItems } from "./guest-search.ts";
import styles from "./sohbet.module.css";

export function GuestResultsSection({
  items,
  headingId,
}: {
  items: Awaited<ReturnType<typeof searchGuestItems>>;
  headingId: string;
}) {
  if (items.length === 0) return null;
  return (
    <section className={styles.results} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.resultsHeading}>
        Sana uygun seçenekler
      </h2>
      <ChatResultGrid items={items} labelledBy={headingId} />
    </section>
  );
}

/** Karar 0343: girişten önce görülen sonuçlar sohbet içinde aynı adımlardan yeniden kurulur. */
export async function GuestReplayResults({
  search,
  headingId,
}: {
  search: GuestSearchRef;
  headingId: string;
}) {
  const db = getDatabase();
  const { parsed } = await resolveGuestSearch(db, search.query, decodeInputs(search.steps));
  if (!parsed) return null;
  return <GuestResultsSection items={await searchGuestItems(db, parsed)} headingId={headingId} />;
}
