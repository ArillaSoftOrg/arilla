import {
  autoCollectFlagEnabled,
  type CatalogCollectionStatus,
  type CollectionSourceDef,
  enabledCollectionSources,
  getCatalogFunnel,
  getCollectionOverview,
  getCollectionStatus,
  listCollectionTemplates,
  MAX_TEMPLATE_PAGES,
  type ScheduleState,
  type TemplateView,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { requireCapability } from "../../../lib/dal.ts";
import styles from "../../admin.module.css";
import { KpiCard, KpiGroup, Notice, PageHeader, Section } from "../../admin-ui.tsx";
import { formatCount, formatDateOrDash, formatPermissionBasis } from "../../format.ts";
import { TableScroll } from "../../table-scroll-client.tsx";
import { AutoCollectProvider } from "./auto-collect.tsx";
import { CatalogFunnelSection } from "./catalog-funnel-section.tsx";
import {
  BLOCKED_TEXT,
  limitText,
  METHOD_TEXT,
  OVERVIEW_ERROR_TEXT,
  SCHEDULE_TEXT,
} from "./collection-copy.ts";
import { CollectorClient } from "./collector-client.tsx";
import { DiscoveryClient } from "./discovery-client.tsx";
import { DocumentLoadGuard } from "./document-load-guard.tsx";
import { type SourceTab, SourceTabs } from "./source-tabs.tsx";
import {
  deleteTemplateAction,
  saveTemplateAction,
  toggleTemplateAction,
} from "./template-actions.ts";
import { ExtensionRelayClient } from "./trendyol/trendyol-client.tsx";

/**
 * Tek toplama merkezi (karar 0230): tüm kaynaklar tek sayfada, tek zamanlayıcıyla. Toplama yine
 * yalnız yöneticinin KENDİ tarayıcısında çalışır (0117 doğrudan okuma, 0118 eklenti); sunucu
 * kaynağa istek atmaz. Kota, aralık ve bütçe kaynak politikasından; tetikleyici son sözü söyler.
 * Kök yol ve Trendyol eklentisinin eşleştiği yol bu bileşeni gösterir.
 */
export interface CollectionHubParams {
  kaynak?: string;
  sablon_ok?: string;
  sablon_hata?: string;
}

interface SourceData {
  def: CollectionSourceDef;
  status: CatalogCollectionStatus | null;
  schedule: ScheduleState | null;
  templates: TemplateView[];
}

export async function CollectionHub({
  page,
  initialSource,
  params,
}: {
  /** Bu belgenin yolu (şablon formları buraya döner). */
  page: string;
  initialSource: string;
  params: CollectionHubParams;
}) {
  const { actor } = await requireCapability("catalog.write");
  const db = getDatabase();
  const autoEnabled = autoCollectFlagEnabled();
  const sources = enabledCollectionSources();
  const overview = await getCollectionOverview(db, actor, { flagEnabled: autoEnabled });
  const data: SourceData[] = [];
  for (const def of sources) {
    const entry = overview.sources.find((e) => e.source === def.id);
    const browser = def.method === "browser_fetch" || def.method === "browser_extension";
    data.push({
      def,
      status: browser && entry?.schedule ? await getCollectionStatus(db, actor, def.id) : null,
      schedule: entry?.schedule ?? null,
      templates: browser ? await listCollectionTemplates(db, actor, def.id) : [],
    });
  }
  const hasHepsiburada = data.some((d) => d.def.method === "browser_fetch" && d.status);
  const funnel = hasHepsiburada ? await getCatalogFunnel(db, actor, "hepsiburada") : null;
  const labels = Object.fromEntries(sources.map((s) => [s.id, s.label]));
  const active = params.kaynak ?? initialSource;

  const tabs: SourceTab[] = data.map((d) => ({
    id: d.def.id,
    label: d.def.label,
    panel: (
      <SourcePanel
        data={d}
        page={page}
        funnel={d.def.method === "browser_fetch" ? funnel : null}
        notice={params.kaynak === d.def.id ? params : {}}
      />
    ),
  }));

  return (
    <div className={styles.page}>
      <DocumentLoadGuard />
      <PageHeader title="Katalog toplama">
        <p className={styles.muted}>
          Tüm kaynaklar tek yerden: ürünler bu sayfadaki tarayıcıdan okunur ve kataloğa aktarılır.
          Zamanlanmış toplama sırası gelen kaynağın etkin şablonunu kullanır; kota ve izin her
          kaynağın kendi politikasındadır.
        </p>
      </PageHeader>

      <Section
        id="genel-bakis"
        title="Genel bakış"
        description="Sırası gelen kaynak: vadesi gelmiş kaynaklardan son koşusu en eski olan. Aynı anda tek zamanlanmış koşu açılır."
      >
        <TableScroll>
          <table className={styles.table}>
            <caption className={styles.srOnly}>Toplama kaynakları</caption>
            <thead>
              <tr>
                <th scope="col">Kaynak</th>
                <th scope="col">Yöntem</th>
                <th scope="col">Zamanlanmış toplama</th>
                <th scope="col">En erken</th>
                <th scope="col">Son koşu</th>
                <th scope="col">Şablon</th>
              </tr>
            </thead>
            <tbody>
              {overview.sources.map((e) => {
                const s = e.schedule;
                const state = !s
                  ? (OVERVIEW_ERROR_TEXT[e.error ?? ""] ?? e.error ?? "-")
                  : s.due
                    ? overview.next === e.source
                      ? "Sırada"
                      : "Zamanı geldi"
                    : s.blockedBy
                      ? (SCHEDULE_TEXT[s.blockedBy] ?? s.blockedBy)
                      : "Bekliyor";
                return (
                  <tr key={e.source}>
                    <td>{e.label}</td>
                    <td>{METHOD_TEXT[e.method]}</td>
                    <td>{state}</td>
                    <td>{s ? formatDateOrDash(s.nextAllowedAt) : "-"}</td>
                    <td>{s ? formatDateOrDash(s.lastRunAt) : "-"}</td>
                    <td>{s?.template ? templateSummary(s.template) : "-"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
      </Section>

      <AutoCollectProvider autoEnabled={autoEnabled} labels={labels}>
        <SourceTabs tabs={tabs} initial={active} />
      </AutoCollectProvider>
    </div>
  );
}

function templateSummary(t: NonNullable<ScheduleState["template"]>): string {
  const what =
    t.queries.length > 0
      ? `${formatCount(t.queries.length)} sorgu × ${t.maxPages} sayfa`
      : `${formatCount(t.urls.length)} adres`;
  return t.templateName ? `${t.templateName} (${what})` : `Son koşu (${what})`;
}

function SourcePanel({
  data,
  page,
  funnel,
  notice,
}: {
  data: SourceData;
  page: string;
  funnel: Awaited<ReturnType<typeof getCatalogFunnel>> | null;
  notice: Pick<CollectionHubParams, "sablon_ok" | "sablon_hata">;
}) {
  const { def, status, schedule } = data;
  const id = def.id;
  if (!status || !schedule) {
    return (
      <Notice tone="info">
        {def.method === "server_api" || def.method === "server_feed"
          ? "Bu kaynak sunucu bağlayıcısıyla toplanır; bağlayıcı henüz tanımlı değil."
          : "Kaynak politikası okunamadı (collection_source)."}
      </Notice>
    );
  }
  const q = status.quota;
  const open = status.openRun;
  const openIsDiscovery = open?.checkpoint?.mode === "discovery";

  return (
    <>
      <p className={styles.muted}>
        İzin dayanağı: <strong>{formatPermissionBasis(q.permissionBasis)}</strong>. Belgeler
        bağımsız incelenmedi. {q.permissionNote}
      </p>

      <Section id={`kota-${id}`} title="Kota">
        <KpiGroup label={`${def.label} kotası`}>
          <KpiCard
            label="Durum"
            value={
              q.canStart ? "Başlatılabilir" : q.canResume ? "Devam edilebilir" : "Başlatılamaz"
            }
            tone={q.canStart || q.canResume ? "neutral" : "warning"}
            note={q.blockedBy ? BLOCKED_TEXT[q.blockedBy] : undefined}
          />
          <KpiCard
            label="Koşu (son 7 gün · bu ay)"
            value={`${limitText(q.runsThisWeek, q.maxRunsPerWeek)} · ${limitText(q.runsThisMonth, q.maxRunsPerMonth)}`}
            note={`En az aralık ${q.minIntervalDays} gün · sonraki izinli ${formatDateOrDash(q.nextAllowedAt)}`}
          />
          <KpiCard
            label="Bugün HTTP isteği (UTC)"
            value={limitText(q.usage.day.requests, q.limits.dailyMaxRequests)}
            note={`Yenilenme: ${formatDateOrDash(q.usage.dayResetsAt)}`}
          />
          <KpiCard
            label="Bu ay HTTP isteği"
            value={limitText(q.usage.month.requests, q.limits.monthlyMaxRequests)}
            note={`Bu ay işlenen ürün ${limitText(q.usage.month.products, q.limits.monthlyMaxProducts)}`}
          />
          <KpiCard
            label="Zamanlanmış toplama"
            value={schedule.due ? "Zamanı geldi" : schedule.flagEnabled ? "Bekliyor" : "Kapalı"}
            tone={schedule.blockedBy === "open_run" ? "warning" : "neutral"}
            note={`En erken: ${formatDateOrDash(schedule.nextAllowedAt)} · şablon ${
              schedule.template ? templateSummary(schedule.template) : "yok"
            }${schedule.blockedBy ? ` · ${SCHEDULE_TEXT[schedule.blockedBy]}` : ""}`}
          />
        </KpiGroup>
      </Section>

      <TemplatesSection
        source={id}
        kind={def.templateKind}
        page={page}
        templates={data.templates}
        notice={notice}
      />

      {def.method === "browser_fetch" ? (
        <>
          <Section
            id={`toplayici-${id}`}
            title="Elle toplama"
            description="Sorgu listesi senin verdiğin terimlerdir; kaynağın tüm kataloğuna erişim varsayılmaz. Her kaynak isteği arada bekleyerek atılır; 403, 429 ya da doğrulama sayfasında koşu durur."
          >
            <CollectorClient
              source={id}
              canStart={q.canStart}
              openRun={
                open && !openIsDiscovery
                  ? {
                      id: open.id,
                      requestsMade: open.requestsMade,
                      maxRequests: open.maxRequests,
                      expiresAt: open.expiresAt.toISOString(),
                      checkpoint: open.checkpoint,
                    }
                  : null
              }
            />
          </Section>
          <Section
            id={`kesif-${id}`}
            title="Sitemap keşfi (fiyatsız kimlikler)"
            description="Ürün sitemap dosyaları tek tek, bekleyerek indirilir; yalnızca ürün kimliği, adres, görsel ve (varsa) ad kaydedilir. Fiyat yoktur ve uydurulmaz. İndirme için bayt onayı gerekir; onay olmadan hiçbir bayt kabul edilmez. Keşfedilen sayı katalogun tamamı olarak sunulmaz."
          >
            <DiscoveryClient
              source={id}
              canStart={q.canStart}
              openRun={
                open && openIsDiscovery
                  ? {
                      id: open.id,
                      requestsMade: open.requestsMade,
                      requestsReserved: open.requestsReserved,
                      maxRequests: open.maxRequests,
                      maxBytes: open.maxBytes,
                      bytesDownloaded: open.bytesDownloaded,
                      approvedBytes: open.downloadApprovedBytes,
                    }
                  : null
              }
            />
          </Section>
          {funnel ? <CatalogFunnelSection funnel={funnel} /> : null}
        </>
      ) : (
        <Section
          id={`aktarim-${id}`}
          title="Elle toplama (eklenti)"
          description="Okunan: ürün kimliği, ad, marka, satış fiyatı, görseller, kanonik bağlantı, ana satıcı, fiyatın ait olduğu beden ve onun barkodu, kategori yolu (gezinti yolu) ve ürün sayfasındaki özellik tablosu (satıcı beyanıdır, doğrulanmaz). Okunmayan: diğer satıcıların teklifleri, stok, satıcı kişisel bilgileri, yorumlar. Sepet indirimi satış fiyatı sayılmaz. Her açılan ürün ya da liste sayfası bir istektir."
        >
          <ExtensionRelayClient
            source={id}
            canStart={q.canStart}
            openRun={
              open
                ? {
                    id: open.id,
                    requestsMade: open.requestsMade,
                    maxRequests: open.maxRequests,
                    expiresAt: open.expiresAt.toISOString(),
                  }
                : null
            }
          />
        </Section>
      )}

      <Section id={`gecmis-${id}`} title="Son koşular">
        <TableScroll>
          <table className={styles.table}>
            <caption className={styles.srOnly}>Son toplama koşuları</caption>
            <thead>
              <tr>
                <th scope="col">Koşu</th>
                <th scope="col">Durum</th>
                <th scope="col">Başlangıç</th>
                <th scope="col" className="num">
                  İstek
                </th>
                <th scope="col" className="num">
                  Benzersiz ürün
                </th>
              </tr>
            </thead>
            <tbody>
              {status.recentRuns.map((r) => (
                <tr key={r.id}>
                  <td>{r.id}</td>
                  <td>{r.status}</td>
                  <td>{formatDateOrDash(r.reservedAt)}</td>
                  <td className="num">{formatCount(r.requestsMade)}</td>
                  <td className="num">
                    {typeof r.summary?.uniqueRecords === "number"
                      ? formatCount(r.summary.uniqueRecords)
                      : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Section>
    </>
  );
}

const KIND_TEXT = {
  queries: {
    description:
      "Şablon arama sorgusu listesidir (satır başına bir sorgu). Sayfa sayısı sorgu başına en fazla okunacak sonuç sayfasıdır.",
    field: "Sorgular (satır başına bir sorgu; # ile başlayan satır yorumdur)",
    placeholder: "iphone 16\nsamsung galaxy s25",
    pages: "Sorgu başına sayfa",
    unit: "sorgu",
  },
  urls: {
    description:
      "Şablon adres listesidir. Sayfa numarası yazılmamış liste adresi 1–N sayfaya genişler (Trendyol ?pi=2, n11 ?pg=2 …). Arama adresleri desteklenmez.",
    field: "Adresler (satır başına bir adres; # ile başlayan satır yorumdur)",
    placeholder:
      "https://www.trendyol.com/hp-laptop-x-b101849-c103108\nhttps://www.n11.com/bilgisayar/dizustu-bilgisayar",
    pages: "Liste başına sayfa",
    unit: "adres",
  },
} as const;

function TemplatesSection({
  source,
  kind,
  page,
  templates,
  notice,
}: {
  source: string;
  kind: "queries" | "urls";
  page: string;
  templates: TemplateView[];
  notice: Pick<CollectionHubParams, "sablon_ok" | "sablon_hata">;
}) {
  const text = KIND_TEXT[kind];
  const hidden = (
    <>
      <input type="hidden" name="source" value={source} />
      <input type="hidden" name="page" value={page} />
    </>
  );
  return (
    <Section
      id={`sablonlar-${source}`}
      title="Zamanlama şablonları"
      description={`Zamanlanmış toplama (CATALOG_AUTO_COLLECT_ENABLED açıkken) etkin şablonları sırayla kullanır: en uzun süredir çalışmayan önce. ${text.description} Kota, aralık ve istek bütçesi kaynak politikasından gelir.`}
    >
      {notice.sablon_ok ? <Notice tone="success">{notice.sablon_ok}</Notice> : null}
      {notice.sablon_hata ? <Notice tone="error">{notice.sablon_hata}</Notice> : null}
      {templates.length === 0 ? (
        <p className={styles.muted}>
          Henüz şablon yok; zamanlayıcı son kapanan koşunun içeriğini tekrarlar.
        </p>
      ) : (
        templates.map((t) => {
          const items = kind === "queries" ? t.queries : t.urls;
          return (
            <details key={t.id} className={styles.formGrid}>
              <summary>
                <strong>{t.name}</strong> · {t.enabled ? "etkin" : "kapalı"} ·{" "}
                {formatCount(items.length)} {text.unit} × {t.pagesPerList} sayfa
                {kind === "urls" ? ` = ${formatCount(t.expandedCount)} istek` : ""} · son çalışma{" "}
                {formatDateOrDash(t.lastRunAt)}
              </summary>
              <form action={saveTemplateAction} className={styles.formGrid}>
                <input type="hidden" name="form" value="collection-template" />
                <input type="hidden" name="id" value={t.id} />
                {hidden}
                <label>
                  Ad
                  <input type="text" name="name" defaultValue={t.name} maxLength={80} required />
                </label>
                <label>
                  {text.field}
                  <textarea
                    className={styles.textArea}
                    name="items"
                    rows={8}
                    defaultValue={items.join("\n")}
                    required
                  />
                </label>
                <label>
                  {text.pages} (1–{MAX_TEMPLATE_PAGES})
                  <input
                    type="number"
                    name="pagesPerList"
                    min={1}
                    max={MAX_TEMPLATE_PAGES}
                    defaultValue={t.pagesPerList}
                    required
                  />
                </label>
                <label>
                  <input type="checkbox" name="enabled" defaultChecked={t.enabled} /> Etkin
                </label>
                <button type="submit">Kaydet</button>
              </form>
              <form action={toggleTemplateAction}>
                <input type="hidden" name="id" value={t.id} />
                <input type="hidden" name="enabled" value={String(!t.enabled)} />
                {hidden}
                <button type="submit">{t.enabled ? "Kapat" : "Etkinleştir"}</button>
              </form>
              <form action={deleteTemplateAction}>
                <input type="hidden" name="id" value={t.id} />
                {hidden}
                <label>
                  <input type="checkbox" name="confirm" /> Bu şablonu silmeyi onaylıyorum
                </label>
                <button type="submit">Sil</button>
              </form>
            </details>
          );
        })
      )}
      <details>
        <summary>
          <strong>Yeni şablon</strong>
        </summary>
        <form action={saveTemplateAction} className={styles.formGrid}>
          <input type="hidden" name="form" value="collection-template" />
          {hidden}
          <label>
            Ad
            <input type="text" name="name" maxLength={80} required />
          </label>
          <label>
            {text.field}
            <textarea
              className={styles.textArea}
              name="items"
              rows={8}
              placeholder={text.placeholder}
              required
            />
          </label>
          <label>
            {text.pages} (1–{MAX_TEMPLATE_PAGES})
            <input
              type="number"
              name="pagesPerList"
              min={1}
              max={MAX_TEMPLATE_PAGES}
              defaultValue={1}
              required
            />
          </label>
          <label>
            <input type="checkbox" name="enabled" defaultChecked /> Etkin
          </label>
          <button type="submit">Şablonu kaydet</button>
        </form>
      </details>
    </Section>
  );
}
