"use client";

import styles from "./league.module.css";

export default function LeagueError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className={styles.page}>
      <p className={styles.status} role="alert">
        Lig bilgin şu an yüklenemedi. Puanların kayıtlı.
      </p>
      <button type="button" className={styles.cta} onClick={reset}>
        Tekrar dene
      </button>
    </div>
  );
}
