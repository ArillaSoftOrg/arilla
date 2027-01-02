import {
  type AdminFinding,
  AI_OPERATIONS,
  type Capability,
  capabilitiesFor,
  dashboardAttention,
  evaluatePipeline,
  getAdminOverview,
  getOperationsOverview,
  getPipelineEvidence,
  hasCapability,
  MATCH_QUEUE_ALERT_THRESHOLD,
  type MerchantAttentionItem,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import Link from "next/link";
import { Suspense } from "react";
import { requireCapability } from "../lib/dal.ts";
import styles from "./admin.module.css";
import { MobileFold } from "./admin-fold.tsx";
import {
  AlertSummaryList,
  BarList,
  Block,
  DataTable,
  Meter,
  PageHeader,
  Panel,
  Skeleton,
  Stat,
  StatStrip,
  StatusBadge,
  StatusText,
  statusTone,
} from "./admin-ui.tsx";
import {
  attentionLabel,
  formatCost,
  formatCount,
  formatDateOrDash,
  formatDateTime,
  hrefWith,
  PIPELINE_STAGE_INFO,
  pipelineStateLabel,
  statusLabel,
} from "./format.ts";
import {
  StoreExitBreakdowns,
  StoreExitPanel,
  TrafficBreakdowns,
  VisitorTrendPanel,
  ZeroResultPanel,
} from "./overview-sections.tsx";
import { TrafficSummaryGroup } from "./traffic-summary.tsx";

/** Boru hattı listesinde sıra: önce ilgilenilmesi gerekenler, sonra kanıtsızlar, en son güncel olanlar. */
const PIPELINE_ORDER = { warning: 0, unknown: 1, behind: 2, none: 3, ok: 4 } as const;
const PIPELINE_TONE = {
  warning: "critical",
  unknown: "neutral",
  behind: "warning",
  none: "neutral",
  ok: "success",
} as const;

/** Duruma göre sayıları dağılım çubuklarına çevirir. */
function statusBars(record: Record<string, number>) {
  return Object.entries(record).map(([status, value]) => ({
    key: status,
    label: statusLabel(status),
    value,
    tone: status === "success" || status === "done" ? ("success" as const) : statusTone(status),
  }));
}

function PanelSkeleton() {
  return (
    <div className={styles.panelSkeleton} aria-busy="true">
      <Skeleton variant="title" width="40%" />
      <Skeleton variant="value" width="100%" />
    </div>
  );
}

function total(record: Record<string, number>): number {
  return Object.values(record).reduce((sum, n) => sum + n, 0);
}

/** Genel bakışta gösterilen en çok mağaza satırı; liste önem sırasındadır (core). */
const ATTENTION_ROWS = 6;

const PERCENT = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 1 });

/** Tavanın bu oranından sonra kart uyarı rengine döner. */
const CAP_WARNING_RATIO = 0.8;

/** Önceki aynı uzunluktaki döneme göre adet farkı: küçük sayılarda yüzde yanıltır. */
function signed(diff: number): string {
  return diff > 0 ? `+${formatCount(diff)}` : diff < 0 ? `−${formatCount(-diff)}` : "±0";
}

/** Dikkat listesinin önem dağılımı: başlıktaki özet şeridi (yalnızca türetilmiş sayılar). */
function AttentionSummary({ attention }: { attention: readonly AdminFinding[] }) {
  const count = (severity: AdminFinding["severity"]) =>
    attention.filter((finding) => finding.severity === severity).length;
  const critical = count("critical");
  const warning = count("warning");
  const unknown = count("unknown");
  if (attention.length === 0) {
    return <StatusBadge tone="success">Dikkat isteyen bir şey yok</StatusBadge>;
  }
  return (
    <a href="#simdi-dikkat" className={styles.summaryStrip} aria-label="Dikkat listesine git">
      {critical > 0 ? (
        <StatusBadge tone="critical">{`${formatCount(critical)} kritik`}</StatusBadge>
      ) : null}
      {warning > 0 ? (
        <StatusBadge tone="warning">{`${formatCount(warning)} uyarı`}</StatusBadge>
      ) : null}
      {unknown > 0 ? (
        <StatusBadge tone="neutral">{`${formatCount(unknown)} denetlenemedi`}</StatusBadge>
      ) : null}
    </a>
  );
}

/**
 * Genel bakış (docs/decisions/0039 madde 7, 0051, 0055, 0083, 0417, 0419): yalnızca
 * veritabanında gerçekten var olan sayılar; her kart sayının temelini
 * (tam sayım / tahmini) taşır ve sorunu teşhis eden sayfaya gider — ama
 * yalnızca izleyicinin açabildiği sayfaya. "Şimdi dikkat isteyenler"
 * mevcut durumdan türetilir (kalıcı alarm yok). Yönetici işletim
 * bulgularını da görür; moderatör bugün gördüğü sinyallerden (mağazalar,
 * boru hattı, eşleştirme kuyruğu) türetilen listeyi.
 */
export default async function AdminOverviewPage() {
  const { user, actor } = await requireCapability("admin.access");
  const db = getDatabase();
  const can = (capability: Capability) => hasCapability(user.role, capability);
  const [overview, pipelineRaw, ops] = await Promise.all([
    getAdminOverview(db, actor),
    getPipelineEvidence(db, actor),
    can("operations.read") ? getOperationsOverview(db, actor) : Promise.resolve(null),
  ]);
  const pipeline = evaluatePipeline(pipelineRaw, overview.generatedAt);
  const attention = dashboardAttention({
    now: overview.generatedAt,
    merchants: overview.ingest.attention,
    pipeline,
    pendingMatches: overview.pendingMatches,
    ops,
    inboxNew: overview.inboxNew,
  });
  const users = overview.users;
  const linkIf = (capability: Capability, href: string) => (can(capability) ? href : null);

  const failedRuns = overview.ingest.runsLast24h.failed ?? 0;
  const failedLinks = overview.linkRequests7d.failed ?? 0;
  const cost24h = formatCost(overview.apiUsage.last24h);
  const cost7d = formatCost(overview.apiUsage.last7d);
  const stages = [...pipeline].sort((a, b) => PIPELINE_ORDER[a.state] - PIPELINE_ORDER[b.state]);
  const stageCount = (...states: (keyof typeof PIPELINE_ORDER)[]) =>
    stages.filter((stage) => states.includes(stage.state)).length;
  const search = overview.textSearch7d;
  const queueOverThreshold = overview.pendingMatches > MATCH_QUEUE_ALERT_THRESHOLD;
  const attentionMerchants = overview.ingest.attention;
  const shownMerchants = attentionMerchants.slice(0, ATTENTION_ROWS);
  const showTraffic = can("traffic.read");
  const showExits = can("affiliate.read");

  return (
    <div className={styles.page}>
      <div className={styles.overviewHead}>
        <PageHeader
          title="Genel bakış"
          description={`Son güncelleme ${formatDateTime(overview.generatedAt)}`}
          actions={<AttentionSummary attention={attention} />}
        />
      </div>

      <StatStrip label="Öne çıkan göstergeler" cards="hero">
        <Stat
          label="Toplam hesap"
          value={formatCount(users.total)}
          note="Tüm zamanlar · yönetici ve test dahil"
          href={linkIf("users.read", "/yonetim/kullanicilar")}
        />
        <Stat
          label="Aktif kullanıcı (7 gün)"
          value={formatCount(users.active7d)}
          note="Giriş yapmış hesaplar"
          href={linkIf(
            "users.read",
            `/yonetim/kullanicilar?sirala=last_active&aktif_bas=${users.new7d.since}`,
          )}
        />
        <Stat
          label="Yeni kayıt (7 gün)"
          value={formatCount(users.new7d.count)}
          change={signed(users.new7d.count - users.new7d.previous)}
          note={`Önceki 7 gün ${formatCount(users.new7d.previous)}`}
          href={linkIf("users.read", `/yonetim/kullanicilar?kayit_bas=${users.new7d.since}`)}
        />
        <Stat
          label="Metin araması (7 gün)"
          value={formatCount(search.searches)}
          note={
            search.searches > 0
              ? `Sonuçsuz ${PERCENT.format(search.zeroResults / search.searches)}`
              : "Arama yok"
          }
          href={linkIf("dictionary.write", "/yonetim/sozluk?gun=7&sorun=zero")}
        />
        <Stat
          label="Aktif sohbet (7 gün)"
          value={formatCount(overview.activeConversations7d)}
          note="Mesajı olan konuşma"
          href={linkIf("ai.read", "/yonetim/ai#sohbet")}
        />
        <Stat
          label="Mağaza çıkışı (7 gün)"
          value={overview.clicks7d === null ? "Hesaplanamadı" : formatCount(overview.clicks7d)}
          tone={overview.clicks7d === null ? "warning" : "neutral"}
          note={overview.clicks7d === null ? "Sayım zaman aşımına uğradı" : "Attribution kaydı"}
          href={linkIf("affiliate.read", "/yonetim/affiliate")}
        />
        <Stat
          label="Model maliyeti (24 saat)"
          value={cost24h.value}
          note={["Tahmini", cost24h.note, `7 gün: ${cost7d.value}`].filter(Boolean).join(" · ")}
          tone={cost24h.note !== null ? "warning" : "neutral"}
          href={linkIf("ai.read", "/yonetim/ai")}
        />
      </StatStrip>

      <section className={styles.ops} aria-labelledby="operasyon">
        <div className={styles.opsHead}>
          <h2 id="operasyon" className={styles.sectionTitle}>
            Operasyon merkezi
          </h2>
        </div>
        <div className={styles.todo}>
          <Stat
            label="Bekleyen eşleştirme"
            value={formatCount(overview.pendingMatches)}
            tone={queueOverThreshold ? "warning" : "neutral"}
            status={queueOverThreshold ? `${MATCH_QUEUE_ALERT_THRESHOLD} eşiğinin üstünde` : null}
            href={linkIf("matching.review", "/yonetim/eslestirme")}
          />
          {overview.inboxNew === null ? null : (
            <Stat
              label="Yeni mesaj"
              value={formatCount(overview.inboxNew)}
              href={linkIf("messages.read", "/yonetim/mesajlar?durum=new")}
            />
          )}
          <Stat
            label="Dikkat isteyen mağaza"
            value={formatCount(attentionMerchants.length)}
            tone={attentionMerchants.length > 0 ? "warning" : "neutral"}
            href="#dikkat"
          />
          <Stat
            label="Başarısız toplama (24 saat)"
            value={formatCount(failedRuns)}
            tone={failedRuns > 0 ? "critical" : "neutral"}
            href={linkIf("ingest.read", "/yonetim/ingest?durum=failed")}
          />
        </div>

        <div className={styles.opsBody}>
          <div className={styles.opsPart}>
            <h3 id="simdi-dikkat" className={styles.opsTitle}>
              Şimdi dikkat isteyenler
            </h3>
            <AlertSummaryList
              findings={attention}
              allowed={capabilitiesFor(user.role)}
              empty="Şu an dikkat isteyen bir şey yok."
            />
          </div>

          <div className={styles.opsPart}>
            <h3 id="boru-hatti" className={styles.opsTitle}>
              Veri boru hattı
              <span className={styles.opsTally}>
                {`${formatCount(stageCount("ok"))} güncel · ${formatCount(stageCount("none"))} kanıt yok · ${formatCount(stageCount("warning", "behind", "unknown"))} takip`}
              </span>
            </h3>
            <ul className={styles.stages}>
              {stages.map((stage) => (
                <li key={stage.stage}>
                  <span>{PIPELINE_STAGE_INFO[stage.stage].label}</span>
                  <span className={styles.meta}>
                    {stage.lastAt ? formatDateTime(stage.lastAt) : "—"}
                  </span>
                  <StatusBadge tone={PIPELINE_TONE[stage.state]}>
                    {pipelineStateLabel(stage.state)}
                  </StatusBadge>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {can("operations.read") ? (
          <div className={styles.opsFoot}>
            <Link href="/yonetim/islemler">Tüm denetimler (sistem sağlığı)</Link>
            <Link href="/yonetim/islemler#boru-hatti">Boru hattı aşamaları</Link>
          </div>
        ) : null}
      </section>

      {showTraffic || showExits ? (
        <div className={styles.charts}>
          {showTraffic ? (
            <Suspense fallback={<PanelSkeleton />}>
              <VisitorTrendPanel actor={actor} />
            </Suspense>
          ) : null}
          {showExits ? (
            <Suspense fallback={<PanelSkeleton />}>
              <StoreExitPanel actor={actor} />
            </Suspense>
          ) : null}
        </div>
      ) : null}

      <Block id="kullanicilar" title="Ziyaretçiler ve kullanıcılar" scope="Hesaplar: tam sayım">
        <StatStrip>
          <Stat
            label="Yeni kayıt (bugün)"
            value={formatCount(users.newToday.count)}
            change={signed(users.newToday.count - users.newToday.previous)}
            note={`Dün ${formatCount(users.newToday.previous)}`}
            href={linkIf("users.read", `/yonetim/kullanicilar?kayit_bas=${users.newToday.since}`)}
          />
          <Stat
            label="Yeni kayıt (30 gün)"
            value={formatCount(users.new30d.count)}
            change={signed(users.new30d.count - users.new30d.previous)}
            note={`Önceki 30 gün ${formatCount(users.new30d.previous)}`}
            href={linkIf("users.read", `/yonetim/kullanicilar?kayit_bas=${users.new30d.since}`)}
          />
          <Stat
            label="Aktif kullanıcı (bugün)"
            value={formatCount(users.activeToday)}
            note="Son kullanıma göre"
            href={linkIf(
              "users.read",
              `/yonetim/kullanicilar?sirala=last_active&aktif_bas=${users.newToday.since}`,
            )}
          />
          {overview.marketingEligible === null ? null : (
            <Stat
              label="Kampanya alabilecek kullanıcı"
              value={formatCount(overview.marketingEligible)}
              note="İzinli ve doğrulanmış"
              href="/yonetim/kampanyalar"
            />
          )}
        </StatStrip>
        <MobileFold label="Site trafiği ve dağılımlar">
          {showTraffic ? (
            <>
              {/* Karar 0087: GA4 yavaşsa genel bakışı bekletmez (kendi sınırı). */}
              <Suspense fallback={<PanelSkeleton />}>
                <TrafficSummaryGroup actor={actor} />
              </Suspense>
              <Suspense fallback={null}>
                <TrafficBreakdowns actor={actor} />
              </Suspense>
            </>
          ) : null}
        </MobileFold>
      </Block>

      <Block id="kullanim" title="Arama ve sohbet" scope="Son 7 gün · tam sayım">
        <StatStrip>
          <Stat
            label="Sonuçsuz arama"
            value={formatCount(search.zeroResults)}
            note={`${formatCount(search.searches)} aramanın içinde`}
            href={linkIf("dictionary.write", "/yonetim/sozluk?gun=7&sorun=zero")}
          />
          <Stat label="Yedek listeye düşen" value={formatCount(search.fallbacks)} />
          <Stat
            label="Aktif fiyat alarmı"
            value={formatCount(overview.activePriceAlerts)}
            href={linkIf("analytics.read", "/yonetim/yolculuk#alarmlar")}
          />
        </StatStrip>
        <MobileFold label="Link, görsel ve sonuçsuz sorgular">
          <div className={styles.split}>
            <div className={styles.barBox}>
              <BarList
                label={`Link araması: ${formatCount(total(overview.linkRequests7d))}`}
                items={statusBars(overview.linkRequests7d)}
              />
              {can("diagnostics.read") ? (
                <Link
                  href={
                    failedLinks > 0 ? "/yonetim/arama/link?durum=failed" : "/yonetim/arama/link"
                  }
                >
                  Link istekleri
                </Link>
              ) : null}
            </div>
            <div className={styles.barBox}>
              <BarList
                label={`Görsel yükleme: ${formatCount(total(overview.imageUploads7d))}`}
                items={statusBars(overview.imageUploads7d)}
              />
              {can("diagnostics.read") ? (
                <Link href="/yonetim/arama/gorsel">Görsel yüklemeler</Link>
              ) : null}
            </div>
          </div>
          {can("diagnostics.read") ? (
            <Suspense fallback={<PanelSkeleton />}>
              <ZeroResultPanel actor={actor} />
            </Suspense>
          ) : null}
        </MobileFold>
      </Block>

      {showExits ? (
        <Block
          id="yonlendirmeler"
          title="Mağaza yönlendirmeleri"
          scope="Attribution kaydı; davranış analitiği değil"
        >
          <MobileFold label="Yüzey, kanal ve mağaza dağılımı">
            <Suspense fallback={<PanelSkeleton />}>
              <StoreExitBreakdowns actor={actor} />
            </Suspense>
          </MobileFold>
        </Block>
      ) : null}

      {overview.aiCaps ? (
        <Block
          id="ai-tavanlari"
          title="AI maliyeti ve günlük tavanlar"
          scope="Bugünkü çağrı · maliyet tahmini"
          action={<Link href="/yonetim/ai">AI ayrıntısı</Link>}
        >
          <div className={styles.meters}>
            {overview.aiCaps.caps.map((cap) => {
              const full = cap.cap > 0 ? cap.callsToday / cap.cap : 0;
              return (
                <Meter
                  key={cap.operation}
                  label={AI_OPERATIONS[cap.operation]?.label ?? cap.operation}
                  value={cap.callsToday}
                  max={cap.cap}
                  text={`${formatCount(cap.callsToday)} / ${formatCount(cap.cap)} · ${PERCENT.format(full)}`}
                  tone={full >= 1 ? "critical" : full >= CAP_WARNING_RATIO ? "warning" : "neutral"}
                />
              );
            })}
          </div>
          <StatStrip>
            <Stat
              label="Arama hakkı dolan kullanıcı (bugün)"
              value={formatCount(overview.aiCaps.usersAtDailyLimitToday)}
              note={`Bugün hak kullanan: ${formatCount(overview.aiCaps.usersToday)}`}
              href="/yonetim/ai"
            />
          </StatStrip>
        </Block>
      ) : null}

      <Block id="sistem" title="Katalog ve veri akışı" scope="Güncel durum">
        <div>
          <StatStrip>
            <Stat
              label="Aktif mağaza"
              value={`${formatCount(overview.merchants.active)} / ${formatCount(overview.merchants.total)}`}
              note="Aktif / toplam"
              href={linkIf("merchant.read", "/yonetim/magazalar?durum=aktif")}
            />
            <Stat
              label="Eşleşmemiş aktif teklif"
              value={
                overview.unmatchedOffers === null
                  ? "Hesaplanamadı"
                  : `${overview.unmatchedOffers.approximate ? "≈ " : ""}${formatCount(overview.unmatchedOffers.n)}`
              }
              note={overview.unmatchedOffers?.approximate === false ? "Tam sayım" : "Tahmini"}
              href={linkIf("catalog.read", "/yonetim/katalog/teklifler?durum=unmatched")}
            />
          </StatStrip>
        </div>
        <MobileFold
          label={`Koşular ve mağaza ayrıntıları (${formatCount(attentionMerchants.length)})`}
        >
          <div className={styles.barBox}>
            <BarList
              label={`Veri toplama koşuları (24 saat): ${formatCount(total(overview.ingest.runsLast24h))}`}
              items={statusBars(overview.ingest.runsLast24h)}
            />
            {can("ingest.read") ? <Link href="/yonetim/ingest">Koşular</Link> : null}
          </div>
          <Panel
            id="dikkat"
            title="Dikkat gerektiren mağazalar"
            description="Yalnızca aktif mağazalar. Kısmi koşu tek başına sorun sayılmaz (veri yazılmıştır)."
            flush={shownMerchants.length > 0}
            footer={
              attentionMerchants.length > shownMerchants.length ? (
                <>
                  {`${formatCount(shownMerchants.length)} / ${formatCount(attentionMerchants.length)} mağaza gösteriliyor (önem sırasıyla). `}
                  {can("merchant.read") ? (
                    <Link href="/yonetim/magazalar?durum=aktif">Tüm aktif mağazalar</Link>
                  ) : null}
                </>
              ) : null
            }
          >
            <DataTable<MerchantAttentionItem>
              label="Dikkat gerektiren mağazalar"
              rows={shownMerchants}
              rowKey={(item) => item.merchantId}
              stack
              empty={<p className={styles.muted}>Dikkat gerektiren aktif mağaza yok.</p>}
              columns={[
                {
                  key: "magaza",
                  header: "Mağaza",
                  cell: (item) =>
                    can("merchant.read") ? (
                      <Link href={`/yonetim/magazalar/${item.merchantSlug}`}>
                        {item.merchantName}
                      </Link>
                    ) : (
                      item.merchantName
                    ),
                },
                {
                  key: "durum",
                  header: "Durum",
                  cell: (item) => (
                    <div className={styles.list}>
                      {item.states.map((state) => (
                        <span key={state} className={styles.statusBad}>
                          {attentionLabel(state)}
                        </span>
                      ))}
                      {item.failuresSinceSuccess > 1 ? (
                        <span className={styles.meta}>
                          {`${formatCount(item.failuresSinceSuccess)} başarısız koşu (son başarılıdan beri)`}
                        </span>
                      ) : null}
                    </div>
                  ),
                },
                {
                  key: "kosu",
                  header: "Son koşu",
                  cell: (item) =>
                    item.lastRun ? (
                      <div className={styles.list}>
                        <StatusText status={item.lastRun.status} />
                        {can("ingest.read") ? (
                          <Link
                            className={styles.meta}
                            href={hrefWith("/yonetim/ingest", { magaza: item.merchantId })}
                          >
                            {formatDateTime(item.lastRun.startedAt)}
                          </Link>
                        ) : (
                          <span className={styles.meta}>
                            {formatDateTime(item.lastRun.startedAt)}
                          </span>
                        )}
                      </div>
                    ) : (
                      "Hiç çalışmadı"
                    ),
                },
                {
                  key: "yenileme",
                  header: "Son yenileme",
                  cell: (item) => formatDateOrDash(item.lastGoodAt),
                },
              ]}
            />
          </Panel>
        </MobileFold>
      </Block>
    </div>
  );
}
