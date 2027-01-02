/**
 * Genel bakışın yavaş olabilecek bölümleri (0417, 0419). Her biri kendi `Suspense` sınırında
 * çizilir ve yalnız mevcut okuma fonksiyonlarını kullanır; hata olursa bölüm bunu söyler, sayfa
 * açılır. Aynı istekte aynı okuma bir kez yapılır (`cache`).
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
import { cache } from "react";
import { ga4ServerTransport } from "../lib/ga4-identity.ts";
import styles from "./admin.module.css";
import { BarList, DataTable, Panel } from "./admin-ui.tsx";
import {
  acquisitionChannelLabel,
  channelLabel,
  clickSurfaceLabel,
  deviceLabel,
  diagnosticsHref,
  formatCount,
} from "./format.ts";
import { ClicksBars } from "./takip-baglantilari/clicks-chart.tsx";
import { TrafficChart } from "./trafik/traffic-chart.tsx";

const CLICK_DAYS = 30;
const QUERY_ROWS = 8;
const BREAKDOWN_ROWS = 6;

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

const readTraffic = cache((actor: AdminActor) =>
  getTrafficOverview(
    actor,
    { range: parseTrafficRange({ gun: "28" }, new Date()), granularity: "gun" },
    { store: redisTrafficCacheStore(), transport: ga4ServerTransport() },
  ),
);

const readExits = cache(async (actor: AdminActor) => {
  const now = new Date();
  const overview = await getAffiliateOverview(
    getDatabase(),
    actor,
    { days: CLICK_DAYS },
    now,
  ).catch(() => null);
  return { now, overview };
});

/** Grafik okuması: dönemin en yüksek günlük kullanıcı sayısı. */
const peak = (values: readonly number[]) => Math.max(0, ...values);

export async function VisitorTrendPanel({ actor }: { actor: AdminActor }) {
  const result = await readTraffic(actor);
  const ready = result.state === "ok" || result.state === "stale";
  return (
    <Panel
      id="ziyaretci-egilimi"
      title="Ziyaretçi eğilimi"
      description={`Son 28 gün · GA4 rızalı örneklem${result.state === "stale" ? " · eski veri" : ""}`}
      actions={<Link href="/yonetim/trafik">Trafik ayrıntısı</Link>}
    >
      {ready ? (
        <>
          <p className={styles.chartReadout}>
            <span>
              En yüksek gün{" "}
              <strong>
                {formatCount(peak(result.data.series.map((point) => point.current.users)))}
              </strong>
            </span>
            {result.data.series.some((point) => point.previous) ? (
              <span>
                Önceki dönemde{" "}
                <strong>
                  {formatCount(peak(result.data.series.map((point) => point.previous?.users ?? 0)))}
                </strong>
              </span>
            ) : null}
          </p>
          <TrafficChart series={result.data.series} measure="users" granularity="gun" />
        </>
      ) : (
        <p className={styles.muted}>
          {result.state === "not_configured"
            ? "GA4 raporlaması bağlı değil; grafik üretilmez."
            : "GA4 verisi şu an alınamadı."}
        </p>
      )}
    </Panel>
  );
}

export async function TrafficBreakdowns({ actor }: { actor: AdminActor }) {
  const result = await readTraffic(actor);
  if (result.state !== "ok" && result.state !== "stale") return null;
  const { channels, devices } = result.data;
  return (
    <div className={styles.split}>
      <BarList
        label="Edinme kanalları (oturum, 28 gün)"
        items={channels.rows.slice(0, BREAKDOWN_ROWS).map((row) => ({
          key: row.label,
          label: acquisitionChannelLabel(row.label),
          value: row.primary,
        }))}
      />
      <BarList
        label="Cihaz (kullanıcı, 28 gün)"
        items={devices.rows.slice(0, BREAKDOWN_ROWS).map((row) => ({
          key: row.label,
          label: deviceLabel(row.label),
          value: row.primary,
        }))}
      />
    </div>
  );
}

export async function StoreExitPanel({ actor }: { actor: AdminActor }) {
  const { now, overview } = await readExits(actor);
  return (
    <Panel
      id="magaza-cikisi"
      title="Mağaza çıkışı"
      description="Son 30 gün · attribution kaydı · bugün henüz tamamlanmadı"
      actions={<Link href="/yonetim/affiliate">Gelir ayrıntısı</Link>}
    >
      {!overview ? (
        <p className={styles.muted}>Günlük çıkış sayıları şu an alınamadı.</p>
      ) : overview.totalClicks === 0 ? (
        <p className={styles.muted}>Son 30 günde mağaza çıkışı yok.</p>
      ) : (
        <>
          <p className={styles.chartReadout}>
            <span>
              Toplam (30 gün) <strong>{formatCount(overview.totalClicks)}</strong>
            </span>
            <span>
              En yüksek gün{" "}
              <strong>
                {formatCount(Math.max(0, ...overview.byDay.map((row) => row.clicks)))}
              </strong>
            </span>
          </p>
          <ClicksBars
            series={fillDays(overview.byDay, CLICK_DAYS, now)}
            unitLabel="Gün"
            valueLabel="Çıkış"
            formatLabel={shortDay}
          />
        </>
      )}
    </Panel>
  );
}

export async function StoreExitBreakdowns({ actor }: { actor: AdminActor }) {
  const { overview } = await readExits(actor);
  if (!overview) return <p className={styles.muted}>Çıkış dağılımı şu an alınamadı.</p>;
  return (
    <div className={styles.split3}>
      <BarList
        label="Yüzeye göre (30 gün)"
        empty="Son 30 günde çıkış yok."
        items={overview.bySurface.slice(0, BREAKDOWN_ROWS).map((row) => ({
          key: row.surface ?? "—",
          label: clickSurfaceLabel(row.surface),
          value: row.clicks,
        }))}
      />
      <BarList
        label="Kanala göre (30 gün)"
        empty="Son 30 günde çıkış yok."
        items={overview.byChannel.slice(0, BREAKDOWN_ROWS).map((row) => ({
          key: row.channel,
          label: channelLabel(row.channel),
          value: row.clicks,
        }))}
      />
      <BarList
        label="En çok çıkış alan mağazalar (30 gün)"
        empty="Son 30 günde çıkış yok."
        items={overview.byMerchant
          .filter((row) => row.clicks > 0)
          .slice(0, BREAKDOWN_ROWS)
          .map((row) => ({ key: String(row.merchantId), label: row.name, value: row.clicks }))}
      />
    </div>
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
      title="Sonuç bulunamayan aramalar"
      description="Son 7 gün · kimliksiz sorgu özeti"
      flush={(listing?.rows.length ?? 0) > 0}
      actions={<Link href="/yonetim/sozluk?gun=7&sorun=zero">Tümü</Link>}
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
              header: "Sonuçsuz",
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
