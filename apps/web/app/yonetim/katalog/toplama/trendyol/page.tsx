import {
  autoCollectFlagEnabled,
  getCollectionSchedule,
  getCollectionStatus,
  isSourceFlagEnabled,
  listCollectionTemplates,
  MAX_TEMPLATE_PAGES,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { notFound } from "next/navigation";
import { requireCapability } from "../../../../lib/dal.ts";
import styles from "../../../admin.module.css";
import { KpiCard, KpiGroup, Notice, PageHeader, Section } from "../../../admin-ui.tsx";
import { formatCount, formatDateOrDash, formatPermissionBasis } from "../../../format.ts";
import {
  deleteTemplateAction,
  saveTemplateAction,
  toggleTemplateAction,
} from "./template-actions.ts";
import { TrendyolRelayClient } from "./trendyol-client.tsx";

/**
 * Trendyol katalog toplama (karar 0118). Trendyol CORS açmadığı için sayfaları bu sunucu ya da
 * bu sayfa çekmez: yönetici Trendyol sayfasını KENDİ açar, eklenti açık sayfadaki veriyi okur
 * (ek ağ isteği yok) ve buraya iletir; bu sayfa kimlikli yönetim API'sine gönderir. Kota ve
 * istek bütçesi veritabanında zorunludur. `TRENDYOL_COLLECTION_ENABLED` kapalıyken sayfa yoktur.
 */
export const dynamic = "force-dynamic";

const BLOCKED_TEXT: Record<string, string> = {
  disabled: "Kaynak kapalı (collection_source.enabled = false).",
  open_run: "Açık bir toplama koşusu var; sürdürülebilir.",
  interval: "Kaynak politikasındaki en az aralık dolmadı.",
  week: "Son 7 günün koşu hakkı doldu.",
  month: "Bu takvim ayının koşu hakkı doldu.",
  daily_requests: "Bugünkü HTTP isteği hakkı doldu; UTC gün dönümünde yenilenir.",
  monthly_requests: "Bu ayın HTTP isteği hakkı doldu; UTC ay başında yenilenir.",
  monthly_products: "Bu ayın ürün hakkı doldu; UTC ay başında yenilenir.",
};

/** Zamanlanmis toplama engel nedenleri (karar 0221; zamanlayici Hepsiburada ile ortak). */
const SCHEDULE_TEXT: Record<string, string> = {
  flag_off: "Kapalı (CATALOG_AUTO_COLLECT_ENABLED).",
  no_template: "Kapanmış ve sayfa okunmuş bir koşu yok; ilk koşu elle yapılmalı.",
  interval: "Kaynak politikasındaki en az aralık dolmadı.",
  week: "Son 7 günün koşu hakkı doldu.",
  month: "Bu takvim ayının koşu hakkı doldu.",
  open_run: "Açık koşu var; elle tamamlanmalı ya da iptal edilmeli.",
  quota: "Kaynak kotası yeni koşuya izin vermiyor.",
};

export default async function TrendyolCollectionPage({
  searchParams,
}: {
  searchParams: Promise<{ sablon_ok?: string; sablon_hata?: string }>;
}) {
  const params = await searchParams;
  const { actor } = await requireCapability("catalog.write");
  if (!isSourceFlagEnabled("trendyol")) notFound();
  const db = getDatabase();
  const autoEnabled = autoCollectFlagEnabled();
  const status = await getCollectionStatus(db, actor, "trendyol");
  const schedule = await getCollectionSchedule(db, actor, "trendyol", {
    flagEnabled: autoEnabled,
  });
  const q = status.quota;
  const templates = await listCollectionTemplates(db, actor, "trendyol");

  return (
    <div className={styles.page}>
      <PageHeader title="Katalog toplama: Trendyol">
        <p className={styles.muted}>
          İzin dayanağı: <strong>{formatPermissionBasis(q.permissionBasis)}</strong>. Belgeler
          bağımsız incelenmedi. {q.permissionNote}
        </p>
      </PageHeader>

      <Section id="kota" title="Kota">
        <KpiGroup label="Kota">
          <KpiCard
            label="Bu ay koşu"
            value={`${formatCount(q.runsThisMonth)} / ${
              q.maxRunsPerMonth === null ? "sınırsız" : formatCount(q.maxRunsPerMonth)
            }`}
          />
          <KpiCard
            label="Son 7 gün koşu"
            value={`${formatCount(q.runsThisWeek)} / ${
              q.maxRunsPerWeek === null ? "sınırsız" : formatCount(q.maxRunsPerWeek)
            }`}
          />
          <KpiCard label="En az aralık" value={`${q.minIntervalDays} gün`} />
          <KpiCard label="Sonraki izinli zaman" value={formatDateOrDash(q.nextAllowedAt)} />
          <KpiCard
            label="Durum"
            value={q.canStart ? "Başlatılabilir" : "Başlatılamaz"}
            tone={q.canStart ? "neutral" : "warning"}
            note={q.blockedBy ? BLOCKED_TEXT[q.blockedBy] : undefined}
          />
          <KpiCard
            label="Zamanlanmış toplama"
            value={schedule.due ? "Zamanı geldi" : schedule.flagEnabled ? "Bekliyor" : "Kapalı"}
            tone={schedule.blockedBy === "open_run" ? "warning" : "neutral"}
            note={`En erken: ${formatDateOrDash(schedule.nextAllowedAt)} · şablon ${
              schedule.template ? `${formatCount(schedule.template.urls.length)} adres` : "yok"
            }${schedule.blockedBy ? ` · ${SCHEDULE_TEXT[schedule.blockedBy]}` : ""}`}
          />
        </KpiGroup>
      </Section>

      <Section
        id="sablonlar"
        title="Zamanlama şablonları"
        description="Zamanlanmış toplama (CATALOG_AUTO_COLLECT_ENABLED açıkken) etkin şablonları sırayla kullanır: en uzun süredir çalışmayan önce. Şablon yalnızca adres listesidir; kota, aralık ve istek bütçesi kaynak politikasından gelir. Sayfa numarası yazılmamış liste adresi 1–N sayfaya genişler (?pi=2, ?pi=3…). Arama adresleri (/sr) desteklenmez."
      >
        {params.sablon_ok ? <Notice tone="success">{params.sablon_ok}</Notice> : null}
        {params.sablon_hata ? <Notice tone="error">{params.sablon_hata}</Notice> : null}
        {templates.length === 0 ? (
          <p className={styles.muted}>
            Henüz şablon yok; zamanlayıcı son kapanan koşunun sayfalarını tekrarlar.
          </p>
        ) : (
          templates.map((t) => (
            <details key={t.id} className={styles.formGrid}>
              <summary>
                <strong>{t.name}</strong> · {t.enabled ? "etkin" : "kapalı"} ·{" "}
                {formatCount(t.urls.length)} adres × {t.pagesPerList} sayfa ={" "}
                {formatCount(t.expandedCount)} istek · son çalışma {formatDateOrDash(t.lastRunAt)}
              </summary>
              <form action={saveTemplateAction} className={styles.formGrid}>
                <input type="hidden" name="form" value="collection-template" />
                <input type="hidden" name="id" value={t.id} />
                <label>
                  Ad
                  <input type="text" name="name" defaultValue={t.name} maxLength={80} required />
                </label>
                <label>
                  Adresler (satır başına bir adres)
                  <textarea
                    className={styles.textArea}
                    name="urls"
                    rows={8}
                    defaultValue={t.urls.join("\n")}
                    required
                  />
                </label>
                <label>
                  Liste başına sayfa (1–{MAX_TEMPLATE_PAGES})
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
                <button type="submit">{t.enabled ? "Kapat" : "Etkinleştir"}</button>
              </form>
              <form action={deleteTemplateAction}>
                <input type="hidden" name="id" value={t.id} />
                <label>
                  <input type="checkbox" name="confirm" /> Bu şablonu silmeyi onaylıyorum
                </label>
                <button type="submit">Sil</button>
              </form>
            </details>
          ))
        )}
        <details>
          <summary>
            <strong>Yeni şablon</strong>
          </summary>
          <form action={saveTemplateAction} className={styles.formGrid}>
            <input type="hidden" name="form" value="collection-template" />
            <label>
              Ad
              <input type="text" name="name" maxLength={80} required />
            </label>
            <label>
              Adresler (satır başına bir adres; # ile başlayan satır yorumdur)
              <textarea
                className={styles.textArea}
                name="urls"
                rows={8}
                placeholder="https://www.trendyol.com/hp-laptop-x-b101849-c103108"
                required
              />
            </label>
            <label>
              Liste başına sayfa (1–{MAX_TEMPLATE_PAGES})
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

      <Section
        id="aktarim"
        title="Aktarım"
        description="Okunan: ürün kimliği, ad, marka, satış fiyatı, görseller, kanonik bağlantı, ana satıcı, fiyatın ait olduğu beden ve onun barkodu. Okunmayan: diğer satıcıların teklifleri, stok, satıcı kişisel bilgileri, yorumlar. Sepet indirimi satış fiyatı sayılmaz. Her açılan ürün ya da liste sayfası bir istektir."
      >
        <TrendyolRelayClient
          autoEnabled={autoEnabled}
          canStart={q.canStart}
          openRun={
            status.openRun
              ? {
                  id: status.openRun.id,
                  requestsMade: status.openRun.requestsMade,
                  maxRequests: status.openRun.maxRequests,
                  expiresAt: status.openRun.expiresAt.toISOString(),
                }
              : null
          }
        />
      </Section>

      <Section id="gecmis" title="Son koşular">
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Koşu</th>
                <th>Durum</th>
                <th>Başlangıç</th>
                <th className="num">Sayfa (istek)</th>
                <th className="num">Benzersiz ürün</th>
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
        </div>
      </Section>
    </div>
  );
}
