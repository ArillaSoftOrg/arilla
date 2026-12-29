import { beforeEach, describe, expect, it, vi } from "vitest";

const latest = vi.fn();
vi.mock("../pricing/fx.ts", () => ({ latestTcmbQuote: (...args: unknown[]) => latest(...args) }));

import { refreshLlmCostFx } from "./cost-fx.ts";
import { llmCostFxSource, setLlmCostFxFromDb } from "./pricing.ts";

const db = {} as never;
const quote = (over: Record<string, unknown> = {}) => ({
  source: "tcmb",
  base: "USD",
  rate: "51.5072",
  rateKind: "forex_selling",
  effectiveDate: "2026-12-24",
  bulletin: null,
  ...over,
});

beforeEach(() => {
  latest.mockReset();
  setLlmCostFxFromDb(null);
});

describe("refreshLlmCostFx", () => {
  it("TCMB kuru okunur ve önbelleğe yazılır; aynı bülten tekrar 'unchanged'", async () => {
    latest.mockResolvedValue(quote());
    expect(await refreshLlmCostFx(db)).toBe("updated");
    expect(llmCostFxSource()).toEqual({ effectiveDate: "2026-12-24" });
    expect(await refreshLlmCostFx(db)).toBe("unchanged");
    latest.mockResolvedValue(quote({ effectiveDate: "2026-12-25", rate: "51.6" }));
    expect(await refreshLlmCostFx(db)).toBe("updated");
  });

  it("veritabanı hatası ya da kur yokluğu mevcut önbelleği KORUR (kur uydurulmaz)", async () => {
    latest.mockResolvedValue(quote());
    await refreshLlmCostFx(db);
    latest.mockRejectedValue(new Error("db down"));
    expect(await refreshLlmCostFx(db)).toBe("unavailable");
    latest.mockResolvedValue(null);
    expect(await refreshLlmCostFx(db)).toBe("unavailable");
    expect(llmCostFxSource()).toEqual({ effectiveDate: "2026-12-24" });
  });

  it("yalnız TCMB/USD kabul edilir; başka kaynak ya da para birimi reddedilir", async () => {
    latest.mockResolvedValue(quote({ source: "exchangerate_dev" }));
    expect(await refreshLlmCostFx(db)).toBe("unavailable");
    latest.mockResolvedValue(quote({ base: "EUR" }));
    expect(await refreshLlmCostFx(db)).toBe("unavailable");
    expect(llmCostFxSource()).toBeNull();
  });
});
