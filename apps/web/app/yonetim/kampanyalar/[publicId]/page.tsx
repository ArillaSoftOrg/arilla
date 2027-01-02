import {
  bulkSendBlockMessage,
  getCampaign,
  getRecipientPreview,
  type MarketingEmailConfig,
  marketingEmailConfigFromEnv,
  RECIPIENT_REASONS,
  renderCampaignPreview,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { EmptyState } from "@arilla/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCapability } from "../../../lib/dal.ts";
import { SITE_BRAND } from "../../../site-config.ts";
import styles from "../../admin.module.css";
import {
  CampaignStatus,
  ErrorNotice,
  KeyValues,
  Notice,
  PageHeader,
  Panel,
  Stat,
  StatStrip,
  StatusText,
} from "../../admin-ui.tsx";
import {
  formatCount,
  formatDateOrDash,
  formatDateTime,
  marketingReasonLabel,
} from "../../format.ts";
import { TableScroll } from "../../table-scroll-client.tsx";
import { CampaignFormClient } from "../campaign-form-client.tsx";
import { CampaignSteps } from "../campaign-steps.tsx";
import layout from "../campaigns.module.css";
import { CampaignOpsClient } from "./campaign-ops-client.tsx";
import { SendCampaignClient } from "./send-campaign-client.tsx";
import { TestSendClient } from "./test-send-client.tsx";

/**
 * Bu sayfanın server action'ları (gönderimi başlat, sonraki parti) sınırlı
 * bir parti işler (`MARKETING_EMAIL_TIME_BUDGET_MS`, varsayılan 25 sn).
 * Platform varsayılan süresi daha kısaysa parti yarıda kesilirdi.
 */
export const maxDuration = 60;

/**
 * Kampanya ayrıntısı (docs/decisions/0048). Taslakta: düzenleme, önizleme,
 * uygun alıcı sayısı (yalnızca toplamlar), test gönderimi, gerçek gönderim.
 * Gönderim başladıktan sonra içerik salt okunur; durum sayıları ve maskeli
 * sorun örnekleri görünür. Alıcı listesi gösterilmez.
 */
export default async function CampaignPage({ params }: { params: Promise<{ publicId: string }> }) {
  const { user, actor } = await requireCapability("marketing.manage");
  const db = getDatabase();
  const campaign = await getCampaign(db, actor, (await params).publicId);
  if (!campaign) notFound();

  const isDraft = campaign.status === "draft";
  const preview = isDraft ? await getRecipientPreview(db, actor) : null;

  let config: MarketingEmailConfig | null = null;
  try {
    config = marketingEmailConfigFromEnv();
  } catch {
    config = null;
  }

  let rendered: { html: string } | null = null;
  try {
    rendered = renderCampaignPreview(campaign, SITE_BRAND);
  } catch {
    rendered = null;
  }

  const tested = campaign.testedVersion === campaign.contentVersion;
  let sendDisabledReason: string | null = null;
  if (!config) sendDisabledReason = "E-posta yapılandırması eksik (SMTP / gönderen adresi).";
  else if (!config.bulkSendAllowed && config.bulkSendBlock) {
    sendDisabledReason = bulkSendBlockMessage(config.bulkSendBlock);
  } else if (!tested) {
    sendDisabledReason =
      "Gerçek gönderimden önce bu içerik sürümünün test e-postasını gönder ve incele.";
  } else if (preview && preview.eligible === 0) {
    sendDisabledReason = "Şu anda uygun alıcı yok.";
  }

  const { counts, recipientCount } = campaign;
  const processed = counts.sent + counts.failed + counts.skipped;

  const info = (
    <Panel id="bilgi" title="Kampanya bilgisi">
      <KeyValues
        items={[
          ["Konu", campaign.subject],
          ["Oluşturan", campaign.creatorLabel ?? "—"],
          ["Oluşturma", formatDateTime(campaign.createdAt)],
          ["Son değişiklik", formatDateTime(campaign.updatedAt)],
          ["İçerik sürümü", String(campaign.contentVersion)],
          ["Test gönderimi", tested ? "Bu sürüm test edildi" : "Bu sürüm henüz test edilmedi"],
          ["Gönderim başlangıcı", formatDateOrDash(campaign.sendStartedAt)],
          ["Bitiş", formatDateOrDash(campaign.completedAt)],
          ["İptal", formatDateOrDash(campaign.cancelledAt)],
        ]}
      />
    </Panel>
  );

  const previewPanel = (
    <Panel id="onizleme" title="Önizleme">
      {rendered ? (
        <iframe
          title="E-posta önizlemesi"
          className={styles.previewFrame}
          // Betik, form ve gezinme kapalı: içerik yine de core'da kaçırılmış düz metin.
          sandbox=""
          srcDoc={rendered.html}
        />
      ) : (
        <ErrorNotice>Önizleme oluşturulamadı: APP_URL tanımlı değil.</ErrorNotice>
      )}
    </Panel>
  );

  return (
    <div className={styles.page}>
      <div className={layout.topLine}>
        <Link href="/yonetim/kampanyalar" className={layout.back}>
          ← E-posta kampanyaları
        </Link>
        {isDraft ? <CampaignSteps current={tested ? "Gönderim" : "Test"} /> : null}
      </div>
      <PageHeader title={campaign.title}>
        <p>
          <CampaignStatus status={campaign.status} />
        </p>
      </PageHeader>

      {campaign.lastErrorCode ? (
        <ErrorNotice>
          {`Son parti işlenemedi: ${marketingReasonLabel(campaign.lastErrorCode)}`}
          {campaign.lastErrorAt ? ` (${formatDateTime(campaign.lastErrorAt)})` : ""}
        </ErrorNotice>
      ) : null}

      {isDraft ? (
        <>
          <div className={layout.two}>
            <Panel id="duzenle" title="Taslağı düzenle">
              <CampaignFormClient
                mode="edit"
                publicId={campaign.publicId}
                contentVersion={campaign.contentVersion}
                title={campaign.title}
                subject={campaign.subject}
                body={campaign.body}
              />
              <CampaignOpsClient publicId={campaign.publicId} canProcess={false} canCancel={true} />
            </Panel>
            {previewPanel}
          </div>

          <div className={layout.three}>
            <Panel id="test" title="Test gönderimi">
              <TestSendClient
                publicId={campaign.publicId}
                contentVersion={campaign.contentVersion}
                defaultRecipient={user.email ?? ""}
              />
            </Panel>
            {preview ? (
              <Panel id="alicilar" title="Alıcılar (şu an)">
                <StatStrip label="Alıcı sayıları" cards>
                  <Stat label="Uygun" value={formatCount(preview.eligible)} />
                  <Stat label="Toplam hesap" value={formatCount(preview.total)} />
                  <Stat label="Hariç" value={formatCount(preview.total - preview.eligible)} />
                </StatStrip>
                <details>
                  <summary>Hariç tutulma nedenleri</summary>
                  <KeyValues
                    items={RECIPIENT_REASONS.filter((reason) => reason !== "eligible").map(
                      (reason) => [
                        marketingReasonLabel(reason),
                        formatCount(preview.excluded[reason as Exclude<typeof reason, "eligible">]),
                      ],
                    )}
                  />
                </details>
                <p className={styles.muted}>
                  Sayı bilgi amaçlıdır. Gerçek gönderimde her alıcı, ileti gönderilmeden hemen önce
                  yeniden denetlenir.
                </p>
              </Panel>
            ) : null}
            <Panel id="gonder" title="Gerçek gönderim">
              <SendCampaignClient
                publicId={campaign.publicId}
                contentVersion={campaign.contentVersion}
                subject={campaign.subject}
                eligibleCount={preview?.eligible ?? 0}
                disabledReason={sendDisabledReason}
              />
            </Panel>
          </div>
          {info}
        </>
      ) : (
        <>
          <Panel id="teslim" title="Teslim durumu">
            <StatStrip label="Teslim sayıları" cards>
              <Stat
                label="Alıcı (başlangıçta)"
                value={recipientCount === null ? "—" : formatCount(recipientCount)}
              />
              <Stat label="Bekliyor" value={formatCount(counts.pending + counts.sending)} />
              <Stat
                label="Sağlayıcıya verildi"
                value={formatCount(counts.sent)}
                note="Sağlayıcı kabul etti; kutuya ulaştığı ayrıca bilinmiyor."
              />
              <Stat
                label="Başarısız"
                value={formatCount(counts.failed)}
                tone={counts.failed > 0 ? "warning" : "neutral"}
              />
              <Stat
                label="Atlandı"
                value={formatCount(counts.skipped)}
                note="Gönderim anında izni/adresi uygun değildi ya da iptal."
              />
            </StatStrip>
            {recipientCount ? (
              <label className={layout.meter}>
                <span>
                  İlerleme: {formatCount(processed)} / {formatCount(recipientCount)} alıcı işlendi
                </span>
                <progress value={processed} max={recipientCount} />
              </label>
            ) : null}
            <CampaignOpsClient
              publicId={campaign.publicId}
              canProcess={campaign.status === "sending"}
              canCancel={campaign.status === "sending"}
            />
            {campaign.status === "sending" ? (
              <Notice>
                Gönderim arka planda partiler hâlinde sürer (cron). Bu sayfanın açık kalması
                gerekmez.
              </Notice>
            ) : null}
          </Panel>

          <div className={layout.split}>
            <Panel id="sorunlar" title="Son sorunlar">
              {campaign.problems.length === 0 ? (
                <EmptyState title="Sorun yok." description="Başarısız ya da atlanan teslim yok." />
              ) : (
                <TableScroll>
                  <table className={styles.table}>
                    <caption className={styles.srOnly}>Gönderim sorunları</caption>
                    <thead>
                      <tr>
                        <th scope="col">Alıcı</th>
                        <th scope="col">Durum</th>
                        <th scope="col">Neden</th>
                        <th scope="col">Zaman</th>
                      </tr>
                    </thead>
                    <tbody>
                      {campaign.problems.map((problem) => (
                        <tr key={problem.deliveryId}>
                          <td>
                            {problem.userPublicId ? (
                              <Link href={`/yonetim/kullanicilar/${problem.userPublicId}`}>
                                {problem.recipientLabel ?? "e-postasız hesap"}
                              </Link>
                            ) : (
                              "silinmiş hesap"
                            )}
                          </td>
                          <td>
                            <StatusText status={problem.state} />
                          </td>
                          <td>{marketingReasonLabel(problem.code)}</td>
                          <td>{formatDateTime(problem.updatedAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
              )}
            </Panel>
            {info}
          </div>
          {previewPanel}
        </>
      )}
    </div>
  );
}
