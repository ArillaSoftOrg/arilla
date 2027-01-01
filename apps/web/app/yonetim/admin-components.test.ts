/** Yönetim ortak bileşenleri: grafik noktaları, karşılaştırma çizgisi ve durum tonu. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { chartPoints, LineChart } from "./admin-chart.tsx";
import { StatusText, statusTone } from "./admin-ui.tsx";

const chart = (previous?: number[]) => {
  const props = { label: "Örnek eğri", values: [1, 4], previous, axis: ["a", "b"] };
  const Demo = () => createElement(LineChart, props as never, "tablo");
  return renderToStaticMarkup(createElement(Demo));
};

describe("chartPoints", () => {
  it("değerleri 100×40 alana yayar; tek değer ortada", () => {
    expect(chartPoints([0, 5, 10], 10)).toBe("0.00,40.00 50.00,20.00 100.00,0.00");
    expect(chartPoints([5], 10)).toBe("50.00,20.00");
    expect(chartPoints([], 10)).toBe("");
  });
});

describe("LineChart", () => {
  it("ölçek karşılaştırma dönemini de kapsar", () => {
    const out = chart([8, 8]);
    expect(out.match(/<polyline/g)).toHaveLength(2);
    expect(out).toContain("0.00,35.00 100.00,20.00");
  });

  it("karşılaştırma yoksa tek çizgi ve açılır tablo", () => {
    const out = chart();
    expect(out.match(/<polyline/g)).toHaveLength(1);
    expect(out).toContain('aria-label="Örnek eğri"');
    expect(out).toContain("Veri tablosu");
  });
});

describe("statusTone", () => {
  it("rozet ve satır içi metin aynı kaynağı kullanır", () => {
    expect(statusTone("failed")).toBe("critical");
    expect(statusTone("running")).toBe("warning");
    expect(statusTone("success")).toBe("neutral");
    expect(renderToStaticMarkup(createElement(StatusText, { status: "failed" }))).toContain(
      "statusBad",
    );
  });
});
