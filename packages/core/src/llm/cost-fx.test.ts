import { afterEach, describe, expect, it } from "vitest";
import type { LlmCall } from "./client.ts";
import {
  estimateLlmCallCost,
  fxMicrosFromRate,
  LLM_COST_FX_ENV,
  llmCostFxSource,
  setLlmCostFxFromDb,
} from "./pricing.ts";

const call: LlmCall = {
  modelVersion: "gemini-3.1-flash-lite",
  httpStatus: 200,
  usage: { inputTokens: 3_000, outputTokens: 500, thoughtTokens: 0, totalTokens: 3_500 },
} as LlmCall;
const at = new Date("2026-12-24T18:00:00Z");

afterEach(() => setLlmCostFxFromDb(null));

describe("Gemini maliyet kuru: TCMB (veritabanı) yedeği", () => {
  it("kur ortamda da veritabanında da yoksa 'fiyatlanmamış' (kur uydurulmaz)", () => {
    expect(estimateLlmCallCost(call, { at, env: {} })).toEqual({
      kind: "unpriced",
      reason: "missing_fx_rate",
    });
  });

  it("ortam kuru YOKKEN taze TCMB kuru kullanılır; 0 değil", () => {
    setLlmCostFxFromDb({ rate: "51.5072", effectiveDate: "2026-12-24" });
    const out = estimateLlmCallCost(call, { at, env: {} });
    expect(out.kind).toBe("estimated");
    // (3000 x 0,25 + 500 x 1,50) USD-mikro/M = 1.500 -> x 51,5072 = 77.260,8 -> yukarı yuvarla
    expect(out.kind === "estimated" && out.costMicros).toBe(77_261);
  });

  it("açık LLM_COST_TRY_PER_USD veritabanı kurunu GEÇER", () => {
    setLlmCostFxFromDb({ rate: "51.5072", effectiveDate: "2026-12-24" });
    const out = estimateLlmCallCost(call, { at, env: { [LLM_COST_FX_ENV]: "40" } });
    expect(out.kind === "estimated" && out.costMicros).toBe(60_000);
  });

  it("4 günden eski kur kullanılmaz (tatil payı 4 gün); gelecek tarihli kur da kullanılmaz", () => {
    setLlmCostFxFromDb({ rate: "51.5072", effectiveDate: "2026-12-20" });
    expect(estimateLlmCallCost(call, { at, env: {} }).kind).toBe("estimated");
    setLlmCostFxFromDb({ rate: "51.5072", effectiveDate: "2026-12-19" });
    expect(estimateLlmCallCost(call, { at, env: {} })).toEqual({
      kind: "unpriced",
      reason: "missing_fx_rate",
    });
    setLlmCostFxFromDb({ rate: "51.5072", effectiveDate: "2026-12-30" });
    expect(estimateLlmCallCost(call, { at, env: {} }).kind).toBe("unpriced");
  });

  it("geçersiz kur metni kabul edilmez ve önbelleği kirletmez", () => {
    setLlmCostFxFromDb({ rate: "0", effectiveDate: "2026-12-24" });
    expect(llmCostFxSource()).toBeNull();
    setLlmCostFxFromDb({ rate: "abc", effectiveDate: "2026-12-24" });
    expect(llmCostFxSource()).toBeNull();
    expect(fxMicrosFromRate("51.50729999")).toBe(51_507_299);
    expect(fxMicrosFromRate("1234567")).toBeNull();
  });
});
