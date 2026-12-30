import type { LeagueOverview } from "@arilla/core";
import styles from "./league.module.css";
import { daysText, progressTarget } from "./league-copy.ts";

/** Haftalik LP ve aktif gun; cubuktaki isaret koruma esigidir. */
export function LeagueProgress({ overview }: { overview: LeagueOverview }) {
  const target = progressTarget(overview);
  const filled = Math.min(100, (overview.lp / target) * 100);
  const keep = Math.min(100, (overview.keepLp / target) * 100);
  return (
    <div className={styles.progressBlock}>
      <div className={styles.figures}>
        <span>
          Bu hafta{" "}
          <strong>
            {overview.lp} / {target} LP
          </strong>
        </span>
        <span>
          <strong>{daysText(overview)}</strong>
        </span>
      </div>
      <div
        className={styles.track}
        role="progressbar"
        aria-label="Haftalık lig puanı"
        aria-valuemin={0}
        aria-valuemax={target}
        aria-valuenow={Math.min(overview.lp, target)}
        aria-valuetext={`${overview.lp} LP, hedef ${target} LP, koruma eşiği ${overview.keepLp} LP`}
      >
        <span className={styles.fill} style={{ inlineSize: `${filled}%` }} />
        {overview.keepLp > 0 ? (
          <span className={styles.keepMark} style={{ insetInlineStart: `${keep}%` }} />
        ) : null}
      </div>
      {overview.keepLp > 0 ? (
        <p className={styles.hint}>Çubuktaki çizgi koruma eşiği: {overview.keepLp} LP</p>
      ) : null}
    </div>
  );
}
