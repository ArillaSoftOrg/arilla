import type { AdminStat } from "@arilla/core";
import styles from "./admin.module.css";
import { Notice } from "./admin-ui.tsx";
import { formatDateTime } from "./format.ts";

/** The batch job runs daily; older than this means a run was missed. */
const STALE_AFTER_MS = 36 * 60 * 60 * 1000;

/** "When was this computed" line of a precomputed section (decision 0368). */
export function StatStamp({ label, stat }: { label: string; stat: AdminStat<unknown> }) {
  if (stat.state === "missing") {
    return (
      <Notice tone="warning">{`${label} henüz hesaplanmadı; değer yerine "—" gösterilir.`}</Notice>
    );
  }
  if (stat.state === "error") {
    return <Notice tone="warning">{`${label} şu an okunamadı.`}</Notice>;
  }
  const stale = Date.now() - stat.computedAt.getTime() > STALE_AFTER_MS;
  return (
    <p className={stale ? styles.statusWarn : styles.meta}>
      {`${label}: son hesaplanma ${formatDateTime(stat.computedAt)}${stale ? " (36 saatten eski)" : ""}.`}
    </p>
  );
}
