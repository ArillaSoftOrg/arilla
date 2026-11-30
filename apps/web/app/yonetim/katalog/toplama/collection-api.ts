/**
 * Toplama sayfasının istemci tarafı ortak parçaları (karar 0230): tek API yardımcısı ve
 * zamanlayıcı yoklama aralıkları. Hepsiburada toplayıcısı, Trendyol aktarımı ve ortak
 * zamanlayıcı aynı sabitleri kullanır.
 */
export const COLLECTION_API = "/api/yonetim/katalog-toplama";
/** Zamanlayıcı sunucuya bu aralıkla sorar (karar 0220); karar sunucuda verilir. */
export const SCHEDULE_POLL_MS = 10 * 60_000;
export const SCHEDULE_FIRST_POLL_MS = 60_000;

export interface ApiResult {
  ok: boolean;
  status: number;
  // biome-ignore lint/suspicious/noExplicitAny: API yanıtı op'a göre değişir; çağıran daraltır.
  data: any;
}

export async function collectionApi(body: Record<string, unknown>): Promise<ApiResult> {
  const res = await fetch(COLLECTION_API, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
}
