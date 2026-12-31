// @vitest-environment jsdom
import { resolveAnalysisImageUrl } from "@arilla/ui";
import { act, createElement, useRef } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSmartMedia } from "./use-smart-media.ts";

const probe = vi.hoisted(() => ({ analyze: vi.fn(), cached: vi.fn() }));
vi.mock("./smart-image-probe.ts", () => ({
  analyzeImage: probe.analyze,
  getCachedEntry: probe.cached,
}));

/** Karar 0388: kart çerçevesi ekranda seçilen dosyaya (sizes, DPR) bağlı değildir. */
const HB = "https://productimages.hepsiburada.net/s/777";
const SRC = `${HB}/450-600/1.jpg`;
const PROBE = `${HB}/120-160/1.jpg`;

describe("resolveAnalysisImageUrl", () => {
  it("varyantli Hepsiburada kaynaginda oran korunarak 120 px sabit dosya", () => {
    expect(resolveAnalysisImageUrl(SRC)).toBe(PROBE);
    expect(resolveAnalysisImageUrl(`${HB}/222-222/1.jpg`)).toBe(`${HB}/120-120/1.jpg`);
  });

  it("AliExpress varyantindan en kucuk dogrulanmis basamak", () => {
    const original = `https://ae-pic-a1.aliexpress-media.com/kf/S${"0".repeat(32)}a.jpg`;
    expect(resolveAnalysisImageUrl(`${original}_640x640.jpg`)).toBe(`${original}_220x220.jpg`);
  });

  it("varyantsiz kaynak: ekrandaki dosya okunur", () => {
    for (const src of [`${HB}/1000-1333/1.jpg`, "https://cdn.example/a.jpg", "", null]) {
      expect(resolveAnalysisImageUrl(src)).toBeNull();
    }
  });
});

describe("useSmartMedia", () => {
  beforeEach(() => {
    probe.analyze.mockReset();
    probe.cached.mockReset();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  async function frameFor(shownFile: string, width: number, height: number) {
    probe.analyze.mockResolvedValue({ ratio: 0.75, box: null });
    function Grid() {
      const ref = useRef<HTMLDivElement>(null);
      const onLoadCapture = useSmartMedia(ref, {}, () => {});
      return createElement(
        "div",
        { ref, onLoadCapture },
        createElement("div", { "data-smart-media": true }, createElement("img", { src: SRC })),
      );
    }
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    await act(async () => root.render(createElement(Grid)));
    const img = host.querySelector("img") as HTMLImageElement;
    Object.defineProperties(img, {
      naturalWidth: { value: width },
      naturalHeight: { value: height },
      complete: { value: true },
      currentSrc: { value: shownFile },
    });
    await act(async () => {
      img.dispatchEvent(new Event("load"));
    });
    const ratio = (host.querySelector("[data-smart-media]") as HTMLElement).style.aspectRatio;
    act(() => root.unmount());
    host.remove();
    return ratio;
  }

  it("iki farkli aday ayni sabit dosyayi okutur ve ayni orani verir", async () => {
    // Yogunluga gore yuvarlanmis dogal boyutlar: 243x324 ve 170x226.
    const ratios = [
      await frameFor(`${HB}/680-907/1.jpg`, 243, 324),
      await frameFor(`${HB}/450-600/1.jpg`, 170, 226),
    ];
    expect(new Set(ratios).size).toBe(1);
    expect(Number.parseFloat(ratios[0] as string)).toBe(0.75);
    // Her istek (erken ve yukleme) ayni sabit dosyayi ister; gercek `analyzeImage` birlestirir.
    for (const call of probe.analyze.mock.calls) expect(call).toEqual([PROBE, PROBE]);
  });

  it("cerceve gorsel yuklenmeden uygulanir", async () => {
    probe.analyze.mockImplementation(async () => {
      probe.cached.mockReturnValue({ ratio: 0.75, box: null });
      return { ratio: 0.75, box: null };
    });
    function Grid() {
      const ref = useRef<HTMLDivElement>(null);
      useSmartMedia(ref, {}, () => {});
      return createElement(
        "div",
        { ref },
        createElement("div", { "data-smart-media": true }, createElement("img", { src: SRC })),
      );
    }
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    await act(async () => root.render(createElement(Grid)));
    const media = host.querySelector("[data-smart-media]") as HTMLElement;
    expect(Number.parseFloat(media.style.aspectRatio)).toBe(0.75);
    expect(probe.analyze.mock.calls).toEqual([[PROBE, PROBE]]);
    act(() => root.unmount());
    host.remove();
  });
});
