// @vitest-environment jsdom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const action = vi.hoisted(() => ({ setChatImageConsentAction: vi.fn() }));
vi.mock("./actions.ts", () => action);
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}));

import {
  ChatImageConsentPrompt,
  placeConsentBubble,
  useChatImageConsentGate,
} from "./chat-image-consent.tsx";
import { CHAT_IMAGE_CONSENT_COPY as COPY } from "./chat-image-consent-copy.ts";

/**
 * Karar 0309: izin, kutudaki fotograf onizlemesine bagli bir konusma balonunda sorulur (karartma
 * yok, sayfa kaymaz); telefonda ya da sigmazsa alt panel. Odak basliga gider, Esc / Vazgec = ret,
 * kayit yazilirken kapatilamaz, kapaninca odak geri doner. Riza verilmeden dosya iletilmez.
 */
let host: HTMLDivElement;
let root: Root;
let trigger: HTMLButtonElement;
let anchorEl: HTMLImageElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.URL.createObjectURL = vi.fn(() => "blob:preview");
  globalThis.URL.revokeObjectURL = vi.fn();
  trigger = document.createElement("button");
  trigger.textContent = "Görselle ara";
  document.body.append(trigger);
  trigger.focus();
  anchorEl = document.createElement("img");
  anchorEl.getBoundingClientRect = () =>
    ({ top: 500, left: 400, width: 64, height: 64, right: 464, bottom: 564 }) as DOMRect;
  document.body.append(anchorEl);
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  action.setChatImageConsentAction.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  trigger.remove();
  anchorEl.remove();
});

/** Balon govdeye tasinir (portal): sorgular `document` uzerinden. */
function popover(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="dialog"][aria-modal="false"]');
}

function button(label: string): HTMLButtonElement {
  const el = [...document.querySelectorAll("button")].find((b) => b.textContent === label);
  if (!el) throw new Error(`dugme yok: ${label}`);
  return el;
}

function renderPrompt(
  props: {
    open?: boolean;
    pending?: boolean;
    onDecline?: () => void;
    anchor?: () => Element | null;
  } = {},
) {
  act(() =>
    root.render(
      createElement(ChatImageConsentPrompt, {
        open: props.open ?? true,
        previewUrl: "blob:x",
        pending: props.pending ?? false,
        error: false,
        onAccept: () => {},
        onDecline: props.onDecline ?? (() => {}),
        anchor: props.anchor,
      }),
    ),
  );
}

describe("balon yerlesimi (saf karar)", () => {
  const anchor = { top: 500, left: 400, width: 64, height: 64 };
  const desktop = { width: 1440, height: 900 };

  it("fotografin ustunde acilir; ok ucu fotografin ortasini gosterir; en fazla 420 px", () => {
    const p = placeConsentBubble({ anchor, viewport: desktop, bubbleHeight: 300 });
    expect(p.mode).toBe("bubble");
    if (p.mode !== "bubble") return;
    expect(p.width).toBe(420);
    expect(p.top + 300).toBeLessThanOrEqual(anchor.top);
    expect(p.left + p.arrowLeft).toBe(anchor.left + anchor.width / 2);
  });

  it("telefon genisliginde, capa yokken ya da ustte sigmazsa alt panel", () => {
    expect(
      placeConsentBubble({ anchor, viewport: { width: 390, height: 844 }, bubbleHeight: 300 }).mode,
    ).toBe("sheet");
    expect(placeConsentBubble({ anchor: null, viewport: desktop, bubbleHeight: 300 }).mode).toBe(
      "sheet",
    );
    expect(
      placeConsentBubble({ anchor: { ...anchor, top: 200 }, viewport: desktop, bubbleHeight: 300 })
        .mode,
    ).toBe("sheet");
  });

  // Olculen gezinme metinleri (y alt sinirlari): baglantilar 53, marka 64 (x 80-301).
  const navText = [
    { left: 80, right: 296, bottom: 64 },
    { left: 345, right: 415, bottom: 53 },
    { left: 447, right: 500, bottom: 53 },
  ];

  it("1440x900 onayli yerlesim: balon gezinme metinlerinin hemen altinda, tamamen gorunur", () => {
    const p = placeConsentBubble({
      anchor: { top: 391, left: 343, width: 64, height: 64 },
      viewport: desktop,
      bubbleHeight: 324,
      obstacles: navText,
    });
    expect(p.mode).toBe("bubble");
    if (p.mode !== "bubble") return;
    expect(p.top).toBe(53);
  });

  it("1280x720 laptop: balon gezinme metinlerini orterdi -> kompakt alt panel", () => {
    const p = placeConsentBubble({
      anchor: { top: 308, left: 263, width: 64, height: 64 },
      viewport: { width: 1280, height: 720 },
      bubbleHeight: 324,
      obstacles: [
        { left: 80, right: 296, bottom: 64 },
        ...navText.slice(1).map((o) => ({ ...o, left: o.left - 5, right: o.right - 5 })),
      ],
    });
    expect(p.mode).toBe("sheet");
  });

  it("icerik tamami sigmiyorsa balon kirpilmaz/kaydirilmaz, alt panel kullanilir", () => {
    const p = placeConsentBubble({
      anchor: { top: 391, left: 343, width: 64, height: 64 },
      viewport: desktop,
      bubbleHeight: 430,
      obstacles: navText,
    });
    expect(p.mode).toBe("sheet");
  });

  it("balonla yatayda cakismayan gezinme ogeleri sinirlamaz", () => {
    const p = placeConsentBubble({
      anchor,
      viewport: desktop,
      bubbleHeight: 300,
      obstacles: [{ left: 1250, right: 1420, bottom: 64 }],
    });
    expect(p.mode === "bubble" && p.top).toBe(500 - 14 - 300);
  });

  it("ekran kenarina dayanan fotografta balon ekran icinde kalir, ok yine fotografi gosterir", () => {
    const p = placeConsentBubble({
      anchor: { top: 500, left: 1380, width: 64, height: 64 },
      viewport: desktop,
      bubbleHeight: 300,
    });
    expect(p.mode).toBe("bubble");
    if (p.mode !== "bubble") return;
    expect(p.left + p.width).toBeLessThanOrEqual(desktop.width - 16);
    expect(p.arrowLeft).toBeLessThanOrEqual(p.width - 24);
  });
});

describe("izin balonu davranisi", () => {
  it("capaya bagli balon olarak acilir (karartma yok); odak basliga gider", () => {
    renderPrompt({ anchor: () => anchorEl });
    const el = popover();
    expect(el).not.toBeNull();
    expect(el?.dataset.placement).toBe("bubble");
    expect(el?.style.getPropertyValue("--consent-arrow-left")).toMatch(/px$/);
    expect(document.querySelector("dialog")).toBeNull();
    expect(document.activeElement?.tagName).toBe("H2");
    expect(document.activeElement?.textContent).toBe(COPY.title);
  });

  it("capa yoksa kompakt alt panel; panelde fotografin kucuk onizlemesi gorunur", () => {
    renderPrompt({});
    expect(popover()?.dataset.placement).toBe("sheet");
    expect(popover()?.querySelector(`img[alt="${COPY.previewAlt}"]`)).not.toBeNull();
  });

  it("Esc ret sayilir; kayit yazilirken Esc kapatmaz ve dugmeler kapali", () => {
    const onDecline = vi.fn();
    renderPrompt({ onDecline, anchor: () => anchorEl });
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    });
    expect(onDecline).toHaveBeenCalledTimes(1);
    const onDecline2 = vi.fn();
    renderPrompt({ pending: true, onDecline: onDecline2, anchor: () => anchorEl });
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    });
    expect(onDecline2).not.toHaveBeenCalled();
    expect(button(COPY.accept).disabled).toBe(true);
    expect(button(COPY.decline).disabled).toBe(true);
  });

  it("kapaninca balon kalkar ve odak acilmadan onceki ogeye doner", () => {
    renderPrompt({ anchor: () => anchorEl });
    expect(document.activeElement).not.toBe(trigger);
    renderPrompt({ open: false });
    expect(popover()).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

describe("riza kapisi (mekanizma degismedi)", () => {
  function Harness({ granted, proceed }: { granted: boolean; proceed: (file: File) => void }) {
    const consent = useChatImageConsentGate(granted, { anchor: () => anchorEl });
    return createElement(
      "div",
      null,
      createElement(
        "button",
        { type: "button", onClick: () => consent.gate(new File(["x"], "a.png"), proceed) },
        "sec",
      ),
      createElement("button", { type: "button", onClick: consent.cancel }, "kaldir"),
      createElement("output", { "data-testid": "waiting" }, consent.waitingPreviewUrl ?? ""),
      consent.prompt,
      createElement("p", null, consent.declinedNotice ?? ""),
    );
  }
  const waiting = () => host.querySelector("output")?.textContent;

  it("riza yokken dosya yalniz yerel onizleme olarak bekler; Vazgec ile iletilmez, kayit yazilmaz", () => {
    const proceed = vi.fn();
    act(() => root.render(createElement(Harness, { granted: false, proceed })));
    act(() => button("sec").click());
    expect(popover()).not.toBeNull();
    expect(waiting()).toBe("blob:preview");
    expect(proceed).not.toHaveBeenCalled();
    act(() => button(COPY.decline).click());
    expect(popover()).toBeNull();
    expect(waiting()).toBe("");
    expect(proceed).not.toHaveBeenCalled();
    expect(action.setChatImageConsentAction).not.toHaveBeenCalled();
    expect(host.textContent).toContain(COPY.declined);
  });

  it("carpi (cancel) fotografi ve balonu kaldirir; kayit yazilmaz", () => {
    const proceed = vi.fn();
    act(() => root.render(createElement(Harness, { granted: false, proceed })));
    act(() => button("sec").click());
    act(() => button("kaldir").click());
    expect(popover()).toBeNull();
    expect(waiting()).toBe("");
    expect(proceed).not.toHaveBeenCalled();
    expect(action.setChatImageConsentAction).not.toHaveBeenCalled();
  });

  it("kabulde once riza kaydedilir, dosya ancak ondan sonra iletilir; balon kapanir", async () => {
    const proceed = vi.fn();
    action.setChatImageConsentAction.mockResolvedValue({ status: "saved" });
    act(() => root.render(createElement(Harness, { granted: false, proceed })));
    act(() => button("sec").click());
    await act(async () => button(COPY.accept).click());
    expect(action.setChatImageConsentAction).toHaveBeenCalledWith(true);
    expect(proceed).toHaveBeenCalledTimes(1);
    expect(popover()).toBeNull();
    expect(waiting()).toBe("");
  });

  it("kayit basarisizsa dosya iletilmez, balon acik kalir ve hata gosterilir", async () => {
    const proceed = vi.fn();
    action.setChatImageConsentAction.mockResolvedValue({ status: "error" });
    act(() => root.render(createElement(Harness, { granted: false, proceed })));
    act(() => button("sec").click());
    await act(async () => button(COPY.accept).click());
    expect(proceed).not.toHaveBeenCalled();
    expect(popover()).not.toBeNull();
    expect(document.body.textContent).toContain(COPY.saveError);
  });

  it("gecerli riza varsa balon acilmaz, dosya dogrudan gecer (yeniden sorulmaz)", () => {
    const proceed = vi.fn();
    act(() => root.render(createElement(Harness, { granted: true, proceed })));
    act(() => button("sec").click());
    expect(popover()).toBeNull();
    expect(proceed).toHaveBeenCalledTimes(1);
  });
});
