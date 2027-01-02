/**
 * Genel bakışın yavaş olabilecek bölümleri (Y4-B2). Her biri kendi `Suspense` sınırında çizilir ve
 * yalnız mevcut okuma fonksiyonlarını kullanır; hata olursa bölüm bunu söyler, sayfa açılır.
 */
import {
  type AdminActor,
  getAffiliateOverview,
  getTrafficOverview,
  listSearchQualityQueries,
  parseTrafficRange,
  redisTrafficCacheStore,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import Link from "next/link";
import { ga4ServerTransport } from "../lib/ga4-identity.ts";
import styles from "./admin.module.css";
import { DataTable, Panel } from "./admin-ui.tsx";
import { diagnosticsHref, formatCount } from "./format.ts";
import { ClicksChart } from "./takip-baglantilari/clicks-chart.tsx";
import { TrafficChart } from "./trafik/traffic-chart.tsx";

const CLICK_DAYS = 30;
const QUERY_ROWS = 8;

const ISTANBUL_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** `2026-03-11` → `11.03`. */
function shortDay(day: string): string {
  const [, month, date] = day.split("-");
  return `${date}.${month}`;
}

/** Veritabanı yalnız çıkış olan günleri döner; boş günler sıfır olarak eklenir. */
export function fillDays(
  rows: readonly { day: string; clicks: number }[],
  days: number,
  now: Date,
): { label: string; clicks: number }[] {
  const byDay = new Map(rows.map((row) => [row.day, row.clicks]));
  return Array.from({ length: days }, (_, index) => {
    const label = ISTANBUL_DAY.format(new Date(now.getTime() - (days - 1 - index) * 86_400_000));
    return { label, clicks: byDay.get(label) ?? 0 };
  });
}

export async function VisitorTrendPanel({ actor }: { actor: AdminActor }) {
  const result = await getTrafficOverview(
    actor,
    { range: parseTrafficRange({ gun: "28" }, new Date()), granularity: "gun" },
    { store: redisTrafficCacheStore(), transport: ga4ServerTransport() },
  );
  // Bağlı değil ya da alınamadı: durumu trafik özet kartı zaten söyler.
  if (result.state !== "ok" && result.state !== "stale") return null;
  return (
    <Panel
      id="ziyaretci-egilimi"
      title="Ziyaretçi eğilimi (28 gün)"
      description={`GA4 rızalı örneklem${result.state === "stale" ? " · eski veri" : ""}.`}
      footer={<Link href="/yonetim/trafik">Trafik ayrıntısı</Link>}
    >
      <TrafficChart series={result.data.series} measure="users" granularity="gun" />
    </Panel>
  );
}

export async function StoreExitPanel({ actor }: { actor: AdminActor }) {
  const now = new Date();
  const overview = await getAffiliateOverview(
    getDatabase(),
    actor,
    { days: CLICK_DAYS },
    now,
  ).catch(() => null);
  return (
    <Panel
      id="magaza-cikisi"
      title="Mağaza çıkışı (30 gün)"
      description="Attribution kayıtları; bugün henüz tamamlanmadı."
      footer={<Link href="/yonetim/affiliate">Gelir ayrıntısı</Link>}
    >
      {overview && overview.totalClicks === 0 ? (
        <p className={styles.muted}>Son 30 günde mağaza çıkışı yok.</p>
      ) : overview ? (
        <ClicksChart
          series={fillDays(overview.byDay, CLICK_DAYS, now)}
          unitLabel="Gün"
          valueLabel="Çıkış"
          formatLabel={shortDay}
        />
      ) : (
        <p className={styles.muted}>Günlük çıkış sayıları şu an alınamadı.</p>
      )}
    </Panel>
  );
}

export async function ZeroResultPanel({ actor }: { actor: AdminActor }) {
  const listing = await listSearchQualityQueries(getDatabase(), actor, {
    days: 7,
    kind: "zero",
  }).catch(() => null);
  return (
    <Panel
      id="sonucsuz-aramalar"
      title="Sonuç bulunamayan aramalar (7 gün)"
      flush={(listing?.rows.length ?? 0) > 0}
      footer={<Link href="/yonetim/sozluk?gun=7&sorun=zero">Sorunlu sorguların tümü</Link>}
    >
      {listing ? (
        <DataTable
          label="Sonuç bulunamayan aramalar"
          rows={listing.rows.slice(0, QUERY_ROWS)}
          rowKey={(row) => row.queryNorm}
          empty={<p className={styles.muted}>Son 7 günde sonuçsuz arama yok.</p>}
          columns={[
            {
              key: "sorgu",
              header: "Sorgu",
              cell: (row) => <Link href={diagnosticsHref(row.queryNorm)}>{row.queryNorm}</Link>,
            },
            {
              key: "sonucsuz",
              header: "Sonuçsuz arama",
              numeric: true,
              cell: (row) => formatCount(row.zeroResults),
            },
          ]}
        />
      ) : (
        <p className={styles.muted}>Sorgu listesi şu an alınamadı.</p>
      )}
    </Panel>
  );
}
