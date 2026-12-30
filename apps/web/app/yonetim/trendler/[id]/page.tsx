import {
  allowedTrendTransitions,
  getTrendClassification,
  getTrendEditor,
  isTrendCoverUploadEnabled,
  isTrendSchedulePolicyEnabled,
  listTrendTerms,
  trendPhase,
  trendScheduleWarnings,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCapability } from "../../../lib/dal.ts";
import styles from "../../admin.module.css";
import { KeyValues, Notice, PageHeader, Panel, StatusBadge } from "../../admin-ui.tsx";
import {
  formatDateOrDash,
  positiveInt,
  trendCurationLabel,
  trendStatusLabel,
  trendTypeLabel,
} from "../../format.ts";
import { toCardView } from "../card-view.ts";
import { SaveNoticeBoundary } from "../save-notice.tsx";
import { formatWindow, PHASE_TONE, phaseLabel, WARNING_TEXT } from "../schedule-ui.ts";
import { TrendActionsClient } from "../trend-actions-client.tsx";
import { TrendCoverClient } from "../trend-cover-client.tsx";
import { TrendCurationClient } from "../trend-curation-client.tsx";
import { TrendFormClient } from "../trend-form-client.tsx";
import { TrendProductsClient } from "../trend-products-client.tsx";

/**
 * Koleksiyon ayrıntısı (karar 0149, `trends.manage`): ayrıntılar, tür (elle/otomatik), ürünler
 * ve hazırlık. Durum, öne çıkarma ve sıra mevcut trend işlemleriyle (karar 0086) yapılır.
 */
export default async function TrendDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { actor } = await requireCapability("trends.manage");
  const id = positiveInt((await params).id);
  if (!id) notFound();
  const editor = await getTrendEditor(getDatabase(), actor, id);
  if (!editor) notFound();
  const [terms, classification] = await Promise.all([
    listTrendTerms(getDatabase(), actor),
    getTrendClassification(getDatabase(), actor, id),
  ]);
  if (!classification) notFound();
  const labelOf = (termId: number) => terms.find((t) => t.id === termId)?.label ?? String(termId);
  const policyEnabled = isTrendSchedulePolicyEnabled();
  const phase = trendPhase(editor.details, new Date());
  const scheduleWarnings = trendScheduleWarnings({
    status: editor.status,
    featured: editor.featured,
    trendType: editor.details.trendType,
    activeFrom: editor.details.activeFrom,
    activeUntil: editor.details.activeUntil,
    phase,
  });
  const manual = editor.curation === "manual";
  const editable = manual && editor.status !== "archived";
  const products = editor.products.map(toCardView);
  const advisories = editor.products.filter((p) => p.showable && p.warnings.length > 0).length;

  return (
    <div className={styles.page}>
      <PageHeader
        title={editor.details.title}
        description={`/trendler/${editor.slug} · ${trendTypeLabel(editor.details.trendType)}`}
        actions={
          <span className={styles.row}>
            <Link href="/yonetim/trendler">Trendlere dön</Link>
            <TrendActionsClient
              row={{
                id: editor.id,
                title: editor.details.title,
                status: editor.status,
                featured: editor.featured,
                transitions: allowedTrendTransitions(editor.status),
                belowThreshold: !editor.meetsThreshold,
                isFirst: false,
                isLast: false,
              }}
            />
          </span>
        }
      />

      {scheduleWarnings.length > 0 ? (
        <Notice title="Takvim uyarıları">
          {scheduleWarnings.map((code) => WARNING_TEXT[code]).join(" ")}
        </Notice>
      ) : null}

      <Panel id="hazirlik" title="Hazırlık">
        <KeyValues
          items={[
            [
              "Durum",
              <StatusBadge key="s" tone={editor.status === "published" ? "success" : "neutral"}>
                {trendStatusLabel(editor.status)}
              </StatusBadge>,
            ],
            ["Ürün seçimi", trendCurationLabel(editor.curation)],
            [
              "Ana kategori",
              classification.primaryTermId ? labelOf(classification.primaryTermId) : "Yok",
            ],
            [
              "İkincil kategoriler",
              classification.secondaryTermIds.map(labelOf).join(", ") || "Yok",
            ],
            ["Temalar", classification.themeTermIds.map(labelOf).join(", ") || "Yok"],
            [
              "Sınıflandırma kaynağı",
              classification.owned
                ? "Editör (elle yönetiliyor)"
                : "Migration / eski yazma (henüz editör devralmadı)",
            ],
            ["Öne çıkan", editor.featured ? "Evet" : "Hayır"],
            [
              "Takvim fazı",
              <span key="p" className={styles.list}>
                <StatusBadge tone={PHASE_TONE[phase]}>
                  {phaseLabel(phase, editor.details.trendType)}
                </StatusBadge>
                {phase !== "permanent" ? (
                  <span className={styles.meta}>
                    {formatWindow(editor.details.activeFrom, editor.details.activeUntil)}
                  </span>
                ) : null}
                <span className={styles.meta}>
                  {policyEnabled
                    ? "Takvim politikası açık: faz public listeleri belirler."
                    : "Takvim politikası kapalı: faz henüz public görünürlüğü etkilemez."}
                </span>
              </span>,
            ],
            [
              "Gösterilebilir ürün",
              `${editor.showableProducts} / ${editor.products.length} (en az ${editor.minProducts})`,
            ],
            [
              "Yayına uygunluk",
              editor.meetsThreshold ? (
                <StatusBadge key="r" tone="success">
                  Eşik sağlanıyor
                </StatusBadge>
              ) : (
                <StatusBadge key="r" tone="warning">
                  {`Eşik altı: ${editor.minProducts - editor.showableProducts} ürün daha gerekli`}
                </StatusBadge>
              ),
            ],
            ["Uyarılı gösterilebilir ürün", String(advisories)],
            [
              "Yayın penceresi",
              `${formatDateOrDash(editor.details.activeFrom)} – ${formatDateOrDash(editor.details.activeUntil)}`,
            ],
          ]}
        />
        {advisories > 0 ? (
          <p className={styles.statusWarn}>
            Bazı ürünlerde fiyat tazeliği ya da teklif uyarısı var. Yayından önce ürün kartlarını
            kontrol et; uyarılar orijinallik iddiası değildir, verinin tazeliğini gösterir.
          </p>
        ) : null}
      </Panel>

      <Panel
        id="urunler"
        title="Ürünler"
        description={
          manual
            ? editor.status === "archived"
              ? "Arşivdeki koleksiyonun ürünleri değişmez; önce taslağa al."
              : "Elle seçilmiş: sırayı ve ürünleri sen belirlersin; otomatik küratör dokunmaz."
            : "Otomatik: ürünleri curate toplu işi seçer. Elle yönetmek için türü değiştir."
        }
        actions={<TrendCurationClient trendId={editor.id} curation={editor.curation} />}
      >
        <TrendProductsClient
          key={products.map((p) => p.id).join(",")}
          trendId={editor.id}
          initial={products}
          editable={editable}
          minProducts={editor.minProducts}
          maxProducts={editor.maxProducts}
          published={editor.status === "published"}
        />
      </Panel>

      <Panel
        id="kapak"
        title="Kapak görseli"
        description="Özel kapak varsa kartlarda o gösterilir; yoksa koleksiyonun ürünlerinden otomatik kolaj. Odak noktası, farklı kart oranlarında görselin hangi bölgesinin korunacağını belirler."
      >
        <SaveNoticeBoundary>
          <TrendCoverClient
            key={JSON.stringify(editor.cover)}
            trendId={editor.id}
            cover={editor.cover}
            uploadEnabled={isTrendCoverUploadEnabled()}
          />
        </SaveNoticeBoundary>
      </Panel>

      <Panel id="ayrintilar" title="Ayrıntılar">
        <SaveNoticeBoundary>
          <TrendFormClient
            key={JSON.stringify([editor.details, classification])}
            terms={terms.map((t) => ({
              id: t.id,
              kind: t.kind,
              slug: t.slug,
              label: t.label,
              isVisible: t.isVisible,
            }))}
            initialClassification={{
              primaryTermId: classification.primaryTermId,
              secondaryTermIds: classification.secondaryTermIds,
              themeTermIds: classification.themeTermIds,
            }}
            mode="edit"
            schedule={{
              policyEnabled: isTrendSchedulePolicyEnabled(),
              status: editor.status,
              featured: editor.featured,
            }}
            trendId={editor.id}
            slug={editor.slug}
            initial={{
              ...editor.details,
              activeFrom: editor.details.activeFrom?.toISOString() ?? null,
              activeUntil: editor.details.activeUntil?.toISOString() ?? null,
            }}
          />
        </SaveNoticeBoundary>
      </Panel>

      <Notice title="Kapsam">
        Ürün, teklif, fiyat ve stok verisi bu ekrandan değişmez. Her işlem gerekçesiyle denetim
        kaydına yazılır; arada başka biri değiştirdiyse kayıt reddedilir ve sayfayı yenilemen
        istenir.
      </Notice>
    </div>
  );
}
