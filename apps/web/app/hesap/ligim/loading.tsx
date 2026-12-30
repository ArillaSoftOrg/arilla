import styles from "./league.module.css";

export default function LeagueLoading() {
  return (
    <div className={styles.page}>
      <p className={styles.hint} role="status">
        Lig bilgin yükleniyor…
      </p>
    </div>
  );
}
