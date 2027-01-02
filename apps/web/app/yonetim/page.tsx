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
  type SignupPeriod,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import Link from "next/link";
import { Suspense } from "react";
import { requireCapability } from "../lib/dal.ts";
import styles from "./admin.module.css";
import {
  AlertSummaryList,
  DataTable,
  KpiCard,
  PageHeader,
  Panel,
  StatusBadge,
  StatusText,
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
import { StoreExitPanel, VisitorTrendPanel, ZeroResultPanel } from "./overview-sections.tsx";
import { TrafficSummaryGroup } from "./traffic-summary.tsx";

function breakdown(record: Record<string, number>): string {
  const entries = Object.entries(record);
  if (entries.length === 0) return "Kayıt yok";
  return entries.map(([status, n]) => `${statusLabel(status)} ${formatCount(n)}`).join(" · ");
}

function total(record: Record<string, number>): number {
  return Object.values(record).reduce((sum, n) => sum + n, 0);
}

/** Genel bakışta gösterilen en çok mağaza satırı; liste önem sırasındadır (core). */
const ATTENTION_ROWS = 8;

const PERCENT = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 1 });

/** Tavanın bu oranından sonra kart uyarı rengine döner. */
const CAP_WARNING_RATIO = 0.8;

/** "Önceki 7 gün: 4 (+2)": fark yüzde değil adet; küçük sayılarda yüzde yanıltır. */
function changeNote(period: SignupPeriod, previousLabel: string): string {
  const diff = period.count - period.previous;
  const signed = diff > 0 ? `+${formatCount(diff)}` : diff < 0 ? `−${formatCount(-diff)}` : "±0";
  return `${previousLabel}: ${formatCount(period.previous)} (${signed})`;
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
 * Genel bakış (docs/decisions/0039 madde 7, 0051, 0055, 0083, 0417): yalnızca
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
  const pipelineIssues = pipeline.filter(
    (stage) => stage.state === "warning" || stage.state === "behind" || stage.state === "unknown",
  );
  const search = overview.textSearch7d;
  const queueOverThreshold = overview.pendingMatches > MATCH_QUEUE_ALERT_THRESHOLD;
  const attentionMerchants = overview.ingest.attention;
  const shownMerchants = attentionMerchants.slice(0, ATTENTION_ROWS);

  return (
    <div className={styles.page}>
      <PageHeader
        title="Genel bakış"
        description={`Son güncelleme ${formatDateTime(overview.generatedAt)} · yalnızca kayıtlı veri; tahmin edilen değerler işaretlidir.`}
        actions={<AttentionSummary attention={attention} />}
      />

      {/* Sıra: yapılacak iş, sorun, gidişat, sonra bütün göstergeler (Y4-B2). */}
      <section className={styles.kpiGroup} aria-labelledby="yapilacaklar">
        <h2 id="yapilacaklar" className={styles.kpiGroupTitle}>
          Yapılacaklar
        </h2>
        <div className={`${styles.kpiGrid} ${styles.todoGrid}`}>
          <KpiCard
            label="Bekleyen eşleştirme"
            value={formatCount(overview.pendingMatches)}
            tone={queueOverThreshold ? "warning" : "neutral"}
            status={queueOverThreshold ? `${MATCH_QUEUE_ALERT_THRESHOLD} eşiğinin üstünde` : null}
            basis="count"
            href={linkIf("matching.review", "/yonetim/eslestirme")}
          />
          {overview.inboxNew === null ? null : (
            <KpiCard
              label="Yeni mesaj"
              value={formatCount(overview.inboxNew)}
              note="Gelen kutusunda durumu yeni olanlar"
              basis="count"
              href={linkIf("messages.read", "/yonetim/mesajlar?durum=new")}
            />
          )}
          <KpiCard
            label="Dikkat isteyen mağaza"
            value={formatCount(attentionMerchants.length)}
            note="Aktif mağazalar"
            tone={attentionMerchants.length > 0 ? "warning" : "neutral"}
            basis="count"
            href="#dikkat"
          />
          <KpiCard
            label="Başarısız toplama (24 saat)"
            value={formatCount(failedRuns)}
            tone={failedRuns > 0 ? "warning" : "neutral"}
            basis="count"
            href={linkIf("ingest.read", "/yonetim/ingest?durum=failed")}
          />
        </div>
      </section>

      <div className={styles.panelGrid}>
        <Panel
          id="simdi-dikkat"
          title="Şimdi dikkat isteyenler"
          description="Mevcut durumdan türetilir; kritik, uyarı ve denetlenemeyen bulgular. Ayrıntı ve önerilen adım her satırda."
          flush={attention.length > 0}
          footer={
            can("operations.read") ? (
              <Link href="/yonetim/islemler">Tüm denetimler (sistem sağlığı)</Link>
            ) : null
          }
        >
          <AlertSummaryList
            findings={attention}
            allowed={capabilitiesFor(user.role)}
            empty="Şu an dikkat isteyen bir şey yok."
          />
        </Panel>
        <Panel
          id="boru-hatti"
          title="Veri boru hattı"
          description="Geride kalan ya da denetlenemeyen aşamalar."
          footer={
            can("operations.read") ? (
              <Link href="/yonetim/islemler#boru-hatti">Tüm aşamalar ve çalıştırma komutları</Link>
            ) : null
          }
        >
          {pipelineIssues.length === 0 ? (
            <p className={styles.muted}>Tüm aşamaların son kanıtı güncel ya da henüz veri yok.</p>
          ) : (
            <ul className={styles.list}>
              {pipelineIssues.map((stage) => (
                <li key={stage.stage} className={styles.row}>
                  <StatusBadge tone={stage.state === "warning" ? "critical" : "warning"}>
                    {pipelineStateLabel(stage.state)}
                  </StatusBadge>
                  <span>{PIPELINE_STAGE_INFO[stage.stage].label}</span>
                  <span
                    className={styles.meta}
                  >{`son kanıt ${formatDateOrDash(stage.lastAt)}`}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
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
                  <Link href={`/yonetim/magazalar/${item.merchantSlug}`}>{item.merchantName}</Link>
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
                      <span className={styles.meta}>{formatDateTime(item.lastRun.startedAt)}</span>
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

      <section className={styles.kpiGroup} aria-labelledby="one-cikanlar">
        <h2 id="one-cikanlar" className={styles.kpiGroupTitle}>
          Öne çıkanlar
        </h2>
        <div className={styles.kpiGrid}>
          <KpiCard
            label="Aktif kullanıcı (7 gün)"
            value={formatCount(users.active7d)}
            note="Giriş yapmış kullanıcının son kullanımı"
            basis="count"
            href={linkIf(
              "users.read",
              `/yonetim/kullanicilar?sirala=last_active&aktif_bas=${users.new7d.since}`,
            )}
          />
          <KpiCard
            label="Yeni kayıt (7 gün)"
            value={formatCount(users.new7d.count)}
            note={changeNote(users.new7d, "Önceki 7 gün")}
            basis="count"
            href={linkIf("users.read", `/yonetim/kullanicilar?kayit_bas=${users.new7d.since}`)}
          />
          <KpiCard
            label="Metin araması (7 gün)"
            value={formatCount(search.searches)}
            note={
              search.searches > 0
                ? `Sonuçsuz ${PERCENT.format(search.zeroResults / search.searches)} · yedek listeye düşen ${formatCount(search.fallbacks)}`
                : "Son 7 günde metin araması yok"
            }
            basis="count"
            href={linkIf("dictionary.write", "/yonetim/sozluk?gun=7&sorun=zero")}
          />
          <KpiCard
            label="Mağaza çıkışı (7 gün)"
            value={overview.clicks7d === null ? "Hesaplanamadı" : formatCount(overview.clicks7d)}
            note={
              overview.clicks7d === null
                ? "Sayım zaman aşımına uğradı (click zaman indeksi yok)"
                : "Attribution kaydı; davranış analitiği değil"
            }
            tone={overview.clicks7d === null ? "warning" : "neutral"}
            basis="count"
            href={linkIf("affiliate.read", "/yonetim/affiliate")}
          />
          <KpiCard
            label="Aktif sohbet (7 gün)"
            value={formatCount(overview.activeConversations7d)}
            note="Mesajı olan konuşma; içerik gösterilmez"
            basis="count"
            href={linkIf("ai.read", "/yonetim/ai#sohbet")}
          />
          <KpiCard
            label="Model maliyeti (24 saat)"
            value={cost24h.value}
            note={[cost24h.note, `7 gün: ${cost7d.value}`].filter(Boolean).join(" · ")}
            tone={cost24h.note !== null ? "warning" : "neutral"}
            basis="estimate"
            href={linkIf("ai.read", "/yonetim/ai")}
          />
        </div>
      </section>

      {can("traffic.read") ? (
        // Karar 0087: GA4 yavaşsa genel bakışı bekletmez (kendi sınırı).
        <Suspense fallback={null}>
          <TrafficSummaryGroup actor={actor} />
        </Suspense>
      ) : null}

      <div className={styles.panelGrid}>
        {can("traffic.read") ? (
          <Suspense fallback={null}>
            <VisitorTrendPanel actor={actor} />
          </Suspense>
        ) : null}
        {can("affiliate.read") ? (
          <Suspense fallback={null}>
            <StoreExitPanel actor={actor} />
          </Suspense>
        ) : null}
        {can("diagnostics.read") ? (
          <Suspense fallback={null}>
            <ZeroResultPanel actor={actor} />
          </Suspense>
        ) : null}
      </div>

      <section className={styles.kpiGroup} aria-labelledby="kullanicilar">
        <h2 id="kullanicilar" className={styles.kpiGroupTitle}>
          Kullanıcılar
        </h2>
        <div className={styles.kpiGrid}>
          <KpiCard
            label="Toplam hesap"
            value={formatCount(users.total)}
            note="Yönetici ve test hesapları dahil"
            basis="count"
            href={linkIf("users.read", "/yonetim/kullanicilar")}
          />
          <KpiCard
            label="Yeni kayıt (bugün)"
            value={formatCount(users.newToday.count)}
            note={changeNote(users.newToday, "Dün")}
            basis="count"
            href={linkIf("users.read", `/yonetim/kullanicilar?kayit_bas=${users.newToday.since}`)}
          />
          <KpiCard
            label="Yeni kayıt (30 gün)"
            value={formatCount(users.new30d.count)}
            note={changeNote(users.new30d, "Önceki 30 gün")}
            basis="count"
            href={linkIf("users.read", `/yonetim/kullanicilar?kayit_bas=${users.new30d.since}`)}
          />
          <KpiCard
            label="Aktif kullanıcı (bugün)"
            value={formatCount(users.activeToday)}
            note="Giriş yapmış kullanıcının son kullanımı"
            basis="count"
            href={linkIf(
              "users.read",
              `/yonetim/kullanicilar?sirala=last_active&aktif_bas=${users.newToday.since}`,
            )}
          />
          {overview.marketingEligible === null ? null : (
            <KpiCard
              label="Kampanya alabilecek kullanıcı"
              value={formatCount(overview.marketingEligible)}
              note="E-posta izni açık ve adresi doğrulanmış"
              basis="count"
              href="/yonetim/kampanyalar"
            />
          )}
        </div>
      </section>
      <section className={styles.kpiGroup} aria-labelledby="kullanim">
        <h2 id="kullanim" className={styles.kpiGroupTitle}>
          Diğer kullanım
        </h2>
        <div className={styles.kpiGrid}>
          <KpiCard
            label="Link araması (7 gün)"
            value={formatCount(total(overview.linkRequests7d))}
            note={breakdown(overview.linkRequests7d)}
            tone={failedLinks > 0 ? "warning" : "neutral"}
            basis="count"
            href={linkIf(
              "diagnostics.read",
              failedLinks > 0 ? "/yonetim/arama/link?durum=failed" : "/yonetim/arama/link",
            )}
          />
          <KpiCard
            label="Görsel yükleme (7 gün)"
            value={formatCount(total(overview.imageUploads7d))}
            note={breakdown(overview.imageUploads7d)}
            basis="count"
            href={linkIf("diagnostics.read", "/yonetim/arama/gorsel")}
          />
          <KpiCard
            label="Aktif fiyat alarmı"
            value={formatCount(overview.activePriceAlerts)}
            basis="count"
            href={linkIf("analytics.read", "/yonetim/yolculuk#alarmlar")}
          />
        </div>
      </section>
      {overview.aiCaps ? (
        <section className={styles.kpiGroup} aria-labelledby="ai-tavanlari">
          <h2 id="ai-tavanlari" className={styles.kpiGroupTitle}>
            AI günlük tavanları
          </h2>
          <div className={styles.kpiGrid}>
            {overview.aiCaps?.caps.map((cap) => {
              const full = cap.cap > 0 ? cap.callsToday / cap.cap : 0;
              return (
                <KpiCard
                  key={cap.operation}
                  label={`${AI_OPERATIONS[cap.operation]?.label ?? cap.operation} (bugün)`}
                  value={`${formatCount(cap.callsToday)} / ${formatCount(cap.cap)}`}
                  note={`Günlük tavanın ${PERCENT.format(full)} kadarı dolu`}
                  tone={full >= 1 ? "critical" : full >= CAP_WARNING_RATIO ? "warning" : "neutral"}
                  basis="count"
                  href="/yonetim/ai"
                />
              );
            })}
            {overview.aiCaps ? (
              <KpiCard
                label="Arama hakkı dolan kullanıcı (bugün)"
                value={formatCount(overview.aiCaps.usersAtDailyLimitToday)}
                note={`Bugün hak kullanan: ${formatCount(overview.aiCaps.usersToday)}`}
                basis="count"
                href="/yonetim/ai"
              />
            ) : null}
          </div>
        </section>
      ) : null}
      <section className={styles.kpiGroup} aria-labelledby="sistem">
        <h2 id="sistem" className={styles.kpiGroupTitle}>
          Katalog ve sistem
        </h2>
        <div className={styles.kpiGrid}>
          <KpiCard
            label="Veri toplama koşuları (24 saat)"
            value={formatCount(total(overview.ingest.runsLast24h))}
            note={breakdown(overview.ingest.runsLast24h)}
            tone={failedRuns > 0 ? "warning" : "neutral"}
            status={failedRuns > 0 ? `${formatCount(failedRuns)} başarısız koşu` : null}
            href={linkIf(
              "ingest.read",
              failedRuns > 0 ? "/yonetim/ingest?durum=failed" : "/yonetim/ingest",
            )}
          />
          <KpiCard
            label="Aktif mağaza"
            value={`${formatCount(overview.merchants.active)} / ${formatCount(overview.merchants.total)}`}
            note="Aktif / toplam"
            basis="count"
            href={linkIf("merchant.read", "/yonetim/magazalar?durum=aktif")}
          />
          <KpiCard
            label="Eşleşmemiş aktif teklif"
            value={
              overview.unmatchedOffers === null
                ? "Hesaplanamadı"
                : `${overview.unmatchedOffers.approximate ? "≈ " : ""}${formatCount(overview.unmatchedOffers.n)}`
            }
            basis={overview.unmatchedOffers?.approximate === false ? "count" : "estimate"}
            href={linkIf("catalog.read", "/yonetim/katalog/teklifler?durum=unmatched")}
          />
        </div>
      </section>
    </div>
  );
}
