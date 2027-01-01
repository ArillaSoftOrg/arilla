import { getLeagueOverview, getMpOverview, isLeagueEnabled } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import Link from "next/link";
import { actionError } from "../../lib/action-error.ts";
import styles from "./league.module.css";
import { formatRange, remainingText } from "./league-copy.ts";
import { LeagueIcon } from "./league-icons.tsx";
import { LeagueRefresh, PointsNotice, WeeklyResult } from "./league-live-client.tsx";
import { LeagueProgress } from "./league-progress.tsx";

/** Hesabim ozet karti. Bayrak kapaliyken hicbir sey cizmez; hatada sifir/dusmus lig gostermez. */
export async function LeagueCard({ userId }: { userId: number }) {
  if (!isLeagueEnabled(userId)) return null;
  let overview: Awaited<ReturnType<typeof getLeagueOverview>>;
  try {
    overview = await getLeagueOverview(getDatabase(), userId);
  } catch (error) {
    actionError(error, "hesap.lig");
    return (
      <section className={styles.card} aria-labelledby="hesap-lig">
        <h2 id="hesap-lig" className={styles.cardName}>
          Ligim
        </h2>
        <p className={styles.status} role="alert">
          Lig bilgin şu an yüklenemedi. Puanların kayıtlı.
        </p>
        <a href="/hesap" className={styles.link}>
          Tekrar dene
        </a>
      </section>
    );
  }
  if (!overview) return null;
  // MP okunamazsa sifir bakiye gosterilmez; lig karti yine cizilir.
  const points = await getMpOverview(getDatabase(), userId).catch((error: unknown) => {
    actionError(error, "hesap.mp");
    return null;
  });
  return (
    <section className={styles.card} aria-labelledby="hesap-lig" data-league-card="">
      <LeagueRefresh nextDayAt={overview.nextDayAt} />
      {overview.weeklyResult ? <WeeklyResult {...overview.weeklyResult} /> : null}
      {points?.adultDeclared && points.notice ? (
        <PointsNotice key={points.notice.lastId} {...points.notice} />
      ) : null}
      <div className={styles.cardHead}>
        <span className={styles.icon}>
          <LeagueIcon league={overview.league.key} size={28} />
        </span>
        <h2 id="hesap-lig" className={styles.cardName}>
          {overview.league.name}
        </h2>
      </div>
      <LeagueProgress overview={overview} />
      <p className={styles.status}>{overview.status.message}</p>
      {overview.status.note ? <p className={styles.hint}>{overview.status.note}</p> : null}
      {points && !points.adultDeclared ? (
        <p className={styles.status}>
          <Link href="/hesap/ligim" className={styles.link}>
            ManiPuan (18+): katılmak için beyan ver
          </Link>
        </p>
      ) : points ? (
        <p className={styles.status}>
          <Link href="/hesap/ligim?bolum=puanlar" className={styles.link}>
            {points.balance} ManiPuan
          </Link>
        </p>
      ) : null}
      <div className={styles.cardFoot}>
        <p className={styles.hint}>
          {formatRange(overview.weekStart, overview.weekEnd)} · {remainingText(overview.weekEndsAt)}{" "}
          · Pazartesi 00.00'da yenilenir
        </p>
        <Link href="/hesap/ligim" className={styles.cta}>
          Ligimi gör <span aria-hidden="true">›</span>
        </Link>
      </div>
    </section>
  );
}
