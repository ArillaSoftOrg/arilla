// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TrendTabs } from "./trend-tabs.tsx";

/** Karar 0316: konu sekmeleri klavye ve çapa davranışı (WAI-ARIA sekme deseni). */
let host: HTMLDivElement;
let root: Root;

const TABS = [
  { key: "featured", label: "Öne Çıkanlar", panel: createElement("p", null, "panel-1") },
  { key: "moda-aksesuar", label: "Moda & Aksesuar", panel: createElement("p", null, "panel-2") },
  { key: "ev-yasam", label: "Ev & Yaşam", panel: createElement("p", null, "panel-3") },
];

function mount() {
  act(() => root.render(createElement(TrendTabs, { label: "Trend konuları", tabs: TABS })));
}

const tabs = () => [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
const panels = () => [...host.querySelectorAll<HTMLElement>('[role="tabpanel"]')];
const selectedIndex = () => tabs().findIndex((t) => t.getAttribute("aria-selected") === "true");

function press(key: string) {
  act(() => {
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.history.replaceState(null, "", "/trendler");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("TrendTabs", () => {
  it("sekme ve panel bağları: aria-controls / aria-labelledby; yalnız seçili panel görünür", () => {
    mount();
    for (const [index, tab] of tabs().entries()) {
      const panel = panels()[index];
      expect(tab.getAttribute("aria-controls")).toBe(panel?.id);
      expect(panel?.getAttribute("aria-labelledby")).toBe(tab.id);
    }
    expect(panels().map((p) => p.hidden)).toEqual([false, true, true]);
  });

  it("ok tuşları döngüsel, Home/End; odak ve seçim birlikte taşınır; roving tabindex", () => {
    mount();
    act(() => tabs()[0]?.focus());
    press("ArrowRight");
    expect(selectedIndex()).toBe(1);
    expect(document.activeElement).toBe(tabs()[1]);
    expect(tabs().map((t) => t.tabIndex)).toEqual([-1, 0, -1]);
    press("End");
    expect(selectedIndex()).toBe(2);
    press("ArrowRight");
    expect(selectedIndex()).toBe(0);
    press("ArrowLeft");
    expect(selectedIndex()).toBe(2);
    press("Home");
    expect(selectedIndex()).toBe(0);
    expect(panels().map((p) => p.hidden)).toEqual([false, true, true]);
  });

  it("tıklama sekmeyi seçer ve adrese çapayı yazar (yeni URL yok, yalnız #)", () => {
    mount();
    act(() => tabs()[2]?.click());
    expect(selectedIndex()).toBe(2);
    expect(window.location.pathname).toBe("/trendler");
    expect(window.location.hash).toBe("#trend-ev-yasam");
  });

  it("eski çapa (#trend-moda) yeni sekmeyi açar ve adresi yeni çapaya düzeltir", () => {
    window.history.replaceState(null, "", "/trendler#trend-moda");
    mount();
    expect(selectedIndex()).toBe(1);
    expect(window.location.hash).toBe("#trend-moda-aksesuar");
  });

  it("eski bölüm çapası, hedef bölüm yoksa tüm koleksiyonlara yönlenir", () => {
    window.history.replaceState(null, "", "/trendler#trend-seasonal");
    mount();
    expect(selectedIndex()).toBe(0);
    expect(window.location.hash).toBe("#trend-all");
  });

  it("adresteki #trend-<anahtar> ilgili sekmeyi açar", () => {
    window.history.replaceState(null, "", "/trendler#trend-moda-aksesuar");
    mount();
    expect(selectedIndex()).toBe(1);
    expect(panels()[1]?.hidden).toBe(false);
  });

  describe("kaydirma ipucu (kenar solmasi)", () => {
    const list = () => host.querySelector<HTMLElement>('[role="tablist"]') as HTMLElement;
    function layout(scrollWidth: number, clientWidth: number, scrollLeft: number) {
      const el = list();
      Object.defineProperty(el, "scrollWidth", { configurable: true, value: scrollWidth });
      Object.defineProperty(el, "clientWidth", { configurable: true, value: clientWidth });
      Object.defineProperty(el, "scrollLeft", {
        configurable: true,
        writable: true,
        value: scrollLeft,
      });
      act(() => {
        el.dispatchEvent(new Event("scroll"));
      });
    }

    it("kisa liste (tasma yok) ve olculemeyen ilk durumda isaret yok", () => {
      mount();
      expect(list().dataset.fade).toBe("none");
      layout(300, 300, 0);
      expect(list().dataset.fade).toBe("none");
    });

    it("yalniz tasma olan yonde: basta end, ortada both, sonda start; geri donunce none/end", () => {
      mount();
      layout(1000, 300, 0);
      expect(list().dataset.fade).toBe("end");
      layout(1000, 300, 200);
      expect(list().dataset.fade).toBe("both");
      layout(1000, 300, 700); // scrollWidth - clientWidth
      expect(list().dataset.fade).toBe("start");
      layout(1000, 300, 699.5); // alt piksel yuvarlama: hala son konum
      expect(list().dataset.fade).toBe("start");
      layout(1000, 300, 0);
      expect(list().dataset.fade).toBe("end");
    });

    it("oklar adli butondur (aria-hidden degil), yalniz tasma yonunde gorunur", () => {
      mount();
      const hints = () => [...host.querySelectorAll<HTMLButtonElement>("button[data-dir]")];
      expect(hints().map((h) => h.getAttribute("aria-label"))).toEqual([
        "Önceki kategorilere kaydır",
        "Sonraki kategorilere kaydır",
      ]);
      for (const hint of hints()) {
        expect(hint.hasAttribute("aria-hidden")).toBe(false);
        expect(hint.getAttribute("aria-controls")).toBe(list().id);
        expect(hint.type).toBe("button");
      }
      const shown = () =>
        hints()
          .filter((h) => h.hasAttribute("data-show"))
          .map((h) => h.dataset.dir);
      layout(1000, 300, 0);
      expect(shown()).toEqual(["end"]);
      layout(1000, 300, 200);
      expect(shown()).toEqual(["start", "end"]);
      layout(1000, 300, 700);
      expect(shown()).toEqual(["start"]);
      layout(300, 300, 0);
      expect(shown()).toEqual([]);
      expect(tabs()).toHaveLength(3);
    });

    it("ok tiklaninca liste kayar; azaltilmis harekette animasyonsuz", () => {
      mount();
      layout(1000, 300, 0);
      const calls: ScrollToOptions[] = [];
      list().scrollBy = ((o: ScrollToOptions) => {
        calls.push(o);
      }) as HTMLElement["scrollBy"];
      const end = host.querySelector<HTMLButtonElement>(
        'button[data-dir="end"]',
      ) as HTMLButtonElement;
      window.matchMedia = ((q: string) => ({
        matches: false,
        media: q,
      })) as typeof window.matchMedia;
      act(() => end.click());
      window.matchMedia = ((q: string) => ({
        matches: true,
        media: q,
      })) as typeof window.matchMedia;
      act(() => end.click());
      expect(calls).toEqual([
        { left: 210, behavior: "smooth" },
        { left: 210, behavior: "auto" },
      ]);
    });

    it("isaret odaga ve erisilebilirlige dokunmaz: tum sekmeler DOM'da, ARIA ayni", () => {
      mount();
      layout(1000, 300, 0);
      expect(tabs()).toHaveLength(3);
      expect(list().getAttribute("role")).toBe("tablist");
      expect(list().getAttribute("aria-label")).toBe("Trend konuları");
    });
  });
});
