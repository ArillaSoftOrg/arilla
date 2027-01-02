import {
  type AdminActor,
  getTrafficSummary,
  parseTrafficRange,
  redisTrafficCacheStore,
} from "@arilla/core";
import { ga4ServerTransport } from "../lib/ga4-identity.ts";
import { Stat, StatStrip } from "./admin-ui.tsx";
import { formatCount, trafficDelta, trafficErrorLabel } from "./format.ts";

/**
 * Genel bakış trafik özeti (karar 0087): son 7 tamamlanmış gün, yalnızca
 * toplamlar (tek GA4 isteği, önbellekli). Mevcut göstergelerin hiçbiri
 * ziyaretçi/oturum ölçmediği için tekrar yok. Ayrıntı `/yonetim/trafik`.
 */
export async function TrafficSummaryGroup({ actor }: { actor: AdminActor }) {
  const range = parseTrafficRange({ gun: "7" }, new Date());
  const result = await getTrafficSummary(
    actor,
    { range },
    { store: redisTrafficCacheStore(), transport: ga4ServerTransport() },
  );
  const href = "/yonetim/trafik?gun=7";
  const title = "Site trafiği (7 gün, GA4 rızalı örneklem)";

  if (result.state === "not_configured" || result.state === "invalid_config") {
    return (
      <StatStrip label={title}>
        <Stat
          label="Site trafiği (GA4)"
          value={result.state === "not_configured" ? "Bağlı değil" : "Ayar geçersiz"}
          note="GA4 raporlaması yapılandırılmadı; sayı üretilmez."
          tone="warning"
          href={href}
        />
      </StatStrip>
    );
  }
  if (result.state === "error") {
    return (
      <StatStrip label={title}>
        <Stat
          label="Site trafiği (GA4)"
          value="Alınamadı"
          note={trafficErrorLabel(result.error)}
          tone="warning"
          href={href}
        />
      </StatStrip>
    );
  }

  const { current, previous } = result.data.totals;
  const note = (before: number) =>
    `GA4 rızalı örneklem · önceki 7 gün ${formatCount(before)}${result.state === "stale" ? " · eski veri" : ""}`;
  return (
    <StatStrip label={title}>
      <Stat
        label="Ziyaretçi (7 gün)"
        value={formatCount(current.users)}
        change={trafficDelta(current.users, previous.users)}
        note={note(previous.users)}
        href={href}
      />
      <Stat
        label="Oturum (7 gün)"
        value={formatCount(current.sessions)}
        change={trafficDelta(current.sessions, previous.sessions)}
        note={note(previous.sessions)}
        href={href}
      />
      <Stat
        label="Sayfa görüntüleme (7 gün)"
        value={formatCount(current.pageViews)}
        change={trafficDelta(current.pageViews, previous.pageViews)}
        note={note(previous.pageViews)}
        href={href}
      />
    </StatStrip>
  );
}
