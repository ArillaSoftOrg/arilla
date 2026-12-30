import {
  cleanupExpiredAuthRecords,
  cronAuthFailureResponse,
  purgeChatImageDerivativesSafely,
  purgeExpiredActivity,
  purgeExpiredConversationsSafely,
  purgeExpiredExternalClicksSafely,
  purgeExpiredFeedbackCommentsSafely,
  purgeExpiredLibrary,
  purgeExpiredLinkSourceEmbeddingsSafely,
  purgeExpiredQueryInterpretationsSafely,
  purgeJobRuns,
  purgeSearchQueryDays,
  reconcileStaleCharges,
  snapshotReportMetricsSafely,
  withJobRun,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";

/**
 * Süresi dolmuş giriş bağlantısı, telefon kodu ve oturumların günlük
 * temizliği. VPS cron konteyneri (`infra/vps/cron/crontab`) burayı
 * tarifeye göre çağırır. İş mantığı `packages/core/src/auth/cleanup.ts`'te - bu route ince
 * bir istemci (CLAUDE.md kural 6). Yanıt yalnızca sayılardır.
 *
 * 0047: askıda kalan arama hakkı ayırmalarının güvenlik ağı da burada
 * (cron günlük çalışır). Uzlaşma durum bilgilidir: bağlı link/görsel
 * kaydına bakar, yaşa göre körlemesine iade etmez.
 *
 * 0049: kişisel veri saklama süreleri de burada (yeni cron açılmaz):
 * analitik olayları 180 gün, sorgu metni 90 gün, giriş/çıkış geçmişi 1 yıl,
 * eski rıza satırlarındaki IP 1 yıl (`packages/core/src/activity/retention.ts`).
 *
 * 0055: koşu `job_run`'a yazılır (`cleanup_auth`) ve 180 günden eski iş
 * koşuları da burada silinir (`purgeJobRuns`).
 *
 * 0054: 90 günden eski arama kalitesi özeti (`search_query_day`) da burada
 * silinir (`purgeSearchQueryDays`).
 *
 * 0059: 90 günden eski model sorgu yorumları (`query_interpretation`) da burada
 * silinir. Diğer saklama işlerinden yalıtılmıştır: hata verirse onlar yine
 * çalışır, koşu `partial` yazılır.
 *
 * 0090: süresi dolmuş, aktif sohbetle ilişkisiz fiyatsız link kaynağı
 * görsel izleri (`image_upload` + `query` embedding) da burada silinir
 * (`packages/core/src/discovery/link-source-retention.ts`). Yalıtılmış adım.
 *
 * 0367: sohbeti artık olmayan görsel türevleri (`image_upload` + `query` embedding) da burada silinir
 * (`packages/core/src/chat/derivatives.ts`). Yalıtılmış adım.
 *
 * 0378: silme adımlarından ÖNCE günlük/aylık toplu sayılar `report_metric_snapshot`'a yazılır
 * (`packages/core/src/admin/report-snapshot.ts`). Yalıtılmış adım: hata silmeleri durdurmaz.
 *
 * 0325: `external_click` 90 günden sonra silinir (`packages/core/src/chat/live-click-retention.ts`). Yalıtılmış adım.
 */
export async function GET(request: Request): Promise<Response> {
  // Sabit zamanli karsilastirma; CRON_SECRET tanimsiz/kisa ise 500 (uc acik
  // kalmaz). Sir ve baslik loglanmaz, yanita konmaz.
  const denied = cronAuthFailureResponse(
    request.headers.get("authorization"),
    process.env.CRON_SECRET,
  );
  if (denied) return denied;

  const db = getDatabase();
  const body = await withJobRun(
    db,
    "cleanup_auth",
    "cron",
    async () => {
      // Karar 0378: ham satırlar silinmeden önce toplu sayılar saklanır (yalıtılmış adım).
      const reportSnapshot = await snapshotReportMetricsSafely(db);
      const result = await cleanupExpiredAuthRecords(db);
      const searchCharges = await reconcileStaleCharges(db);
      const retention = await purgeExpiredActivity(db);
      const jobRuns = await purgeJobRuns(db);
      // Karar 0054: kimliksiz arama kalitesi özeti 90 gün saklanır.
      const searchQueryDays = await purgeSearchQueryDays(db);
      // Karar 0059: model sorgu yorumları 90 gün saklanır (yalıtılmış adım).
      const queryInterpretations = await purgeExpiredQueryInterpretationsSafely(db);
      // Karar 0074: sohbet geçmişi 90 gün saklanır (yalıtılmış adım).
      const conversations = await purgeExpiredConversationsSafely(db);
      // Karar 0079: sohbet geri bildirimi yorumları 90 gün sonra silinir (yalıtılmış adım).
      const feedbackComments = await purgeExpiredFeedbackCommentsSafely(db);
      // Karar 0090: süresi dolmuş link kaynağı görsel izi (yalıtılmış adım).
      const linkSources = await purgeExpiredLinkSourceEmbeddingsSafely(db);
      // Karar 0367: sohbeti kalmamış görsel türevleri (saklama, hesap silme, geç yazan işçi).
      const chatDerivatives = await purgeChatImageDerivativesSafely(db);
      // Karar 0217: Kütüphane 180 gün saklanır (yalıtılmış adım).
      const library = await purgeExpiredLibrary(db).catch(() => ({ deleted: 0, truncated: true }));
      // Karar 0325: external_click 90 gün saklanır (dar DEFINER işlevi; yalıtılmış adım).
      const externalClicks = await purgeExpiredExternalClicksSafely(db);
      return {
        reportSnapshot,
        externalClicks,
        library,
        ...result,
        conversations,
        feedbackComments,
        linkSources,
        chatDerivatives,
        searchCharges,
        retention,
        jobRuns,
        searchQueryDays,
        queryInterpretations,
      };
    },
    // Parti tavanına takılan ya da yalıtılmış adımı başarısız olan temizlik yarımdır.
    (r) => ({
      status:
        r.reportSnapshot.failed !== null ||
        r.truncated ||
        r.library.truncated ||
        r.jobRuns.truncated ||
        r.queryInterpretations.truncated ||
        r.queryInterpretations.failed !== null ||
        r.conversations.truncated ||
        r.conversations.failed !== null ||
        r.feedbackComments.truncated ||
        r.feedbackComments.failed !== null ||
        r.linkSources.truncated ||
        r.linkSources.failed !== null ||
        r.chatDerivatives.failed !== null ||
        r.externalClicks.truncated ||
        r.externalClicks.failed !== null
          ? "partial"
          : "success",
    }),
  );
  return Response.json(body);
}
