// @vitest-environment jsdom
/** Karar 0369: boş ya da tek gözlemli seride grafik, eksen ve değişim çizilmez. */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PriceHistoryClient } from "./price-history-client.tsx";
import { PriceHistorySummary } from "./price-history-summary.tsx";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

const obs = (date: string, priceMinor: number) => ({ date, priceMinor });
const render = (points: ReturnType<typeof obs>[]) =>
  act(() =>
    root.render(
      createElement(PriceHistoryClient, {
        points,
        currency: "TRY",
        today: "2026-10-28",
        horizonDays: 730,
      }),
    ),
  );
const chart = () => container.querySelector("svg");
const text = () => container.textContent ?? "";

describe("fiyat geçmişi grafiği", () => {
  it.each([[[]], [[obs("2026-10-28", 0)]]])("draws nothing without an observation", (points) => {
    render(points);
    expect(chart()).toBeNull();
    expect(text()).toContain("Seçilen dönemde fiyat gözlemi yok.");
    expect(text()).not.toContain("0,01 TL");
  });

  it("states a single observation without range, change or chart", () => {
    render([obs("2026-10-28", 129_900)]);
    expect(chart()).toBeNull();
    expect(container.querySelector("button")).toBeNull();
    expect(container.querySelector("dl")).toBeNull();
    expect(text()).toContain("1.299 TL");
    expect(text()).toContain("Tek fiyat gözlemi var.");
    expect(text()).not.toContain("Değişim");
    expect(text()).not.toContain("Her nokta");
    expect(text()).not.toContain("veri yok");
  });

  it("draws the chart once there are two observations and follows the range", () => {
    render([obs("2026-07-01", 100_000), obs("2026-10-28", 90_000)]);
    expect(chart()).not.toBeNull();
    expect(container.querySelectorAll("circle").length).toBeGreaterThanOrEqual(2);

    const week = [...container.querySelectorAll("button")].find((b) => b.textContent === "7 gün");
    act(() => week?.click());
    expect(chart()).toBeNull();
    expect(text()).toContain("Bu dönemde tek gözlem var.");
  });

  it("does not claim a change in the summary for one observation", () => {
    act(() =>
      root.render(
        createElement(PriceHistorySummary, {
          points: [obs("2025-01-01", 5_000)],
          currency: "TRY",
          today: "2026-10-28",
          horizonDays: 730,
        }),
      ),
    );
    expect(text()).toContain("Tek fiyat gözlemi var (01.01.2025)");
  });
});
