/**
 * Gemini maliyet kurunun veritabanindan beslenmesi (karar 0082 eki, 2026-12-24).
 *
 * `LLM_COST_TRY_PER_USD` tanimsiz oldugu icin gercek E2E'deki Gemini satirlari `cost_micros = 0` ("fiyatlanmamis") yazildi.
 * Kur altyapisi zaten vardir: `fx_rate` (TCMB doviz satis, tarihli, ekleme-yalniz; `pricing/fx.ts`). Bu modul en guncel USD
 * kurunu surec basina onbellege alir; `pricing.ts` yalniz `LLM_COST_TRY_PER_USD` YOKKEN ve kur `MAX_FX_AGE_DAYS`'ten eski
 * DEGILKEN kullanir. Kur yoksa/eskiyse yine "fiyatlanmamis" (kur uydurulmaz, sabit kur yok). Gecmis satirlar yeniden fiyatlanmaz.
 */
import type { Database } from "@arilla/db";
import { latestTcmbQuote } from "../pricing/fx.ts";
import { llmCostFxSource, setLlmCostFxFromDb } from "./pricing.ts";

export type LlmCostFxRefresh = "updated" | "unchanged" | "unavailable";

/** Veritabanindan en guncel TCMB USD kurunu okur ve onbellege yazar. Hata/yoklukta mevcut onbellek KORUNUR. */
export async function refreshLlmCostFx(db: Database): Promise<LlmCostFxRefresh> {
  let quote: Awaited<ReturnType<typeof latestTcmbQuote>>;
  try {
    quote = await latestTcmbQuote(db, "USD");
  } catch {
    return "unavailable";
  }
  if (!quote || quote.source !== "tcmb" || quote.base !== "USD") return "unavailable";
  const before = llmCostFxSource()?.effectiveDate ?? null;
  setLlmCostFxFromDb({ rate: quote.rate, effectiveDate: quote.effectiveDate });
  if (llmCostFxSource() === null) return "unavailable";
  return before === quote.effectiveDate ? "unchanged" : "updated";
}

const REFRESH_INTERVAL_MS = 30 * 60_000;
let timer: ReturnType<typeof setInterval> | null = null;

/**
 * Sunucu acilisinda bir kez okur ve 30 dk'da bir yeniler (TCMB gunde bir bulten yayimlar). Kapanisi engellemez (`unref`).
 * Tekrar cagrilirsa ikinci zamanlayici kurulmaz.
 */
export function startLlmCostFxRefresh(db: Database): void {
  if (timer !== null) return;
  void refreshLlmCostFx(db);
  timer = setInterval(() => void refreshLlmCostFx(db), REFRESH_INTERVAL_MS);
  timer.unref?.();
}
