// @vitest-environment jsdom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
const action = vi.hoisted(() => ({ setChatImageConsentAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
vi.mock("./sohbet/actions.ts", () => action);
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}));

import { HOME_COPY } from "./home-copy.ts";
import { IMAGE_CHAT_COPY } from "./home-image-chat.ts";
import { HomeSearchComposer } from "./home-search-composer-client.tsx";
import { CHAT_IMAGE_CONSENT_COPY as COPY } from "./sohbet/chat-image-consent-copy.ts";

/**
 * Karar 0309, ana sayfa kutusu: riza bekleyen fotograf kutunun sol ustunde YALNIZ yerel onizleme
 * olarak durur ve gonderilemez; izin balonu ona baglidir. Carpi ya da Vazgec fotografi ve balonu
 * kaldirir (kayit yazilmaz). Izin verilince balon kapanir, fotograf kutuda kalir.
 */
let host: HTMLDivElement;
let root: Root;
let openSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  let n = 0;
  globalThis.URL.createObjectURL = vi.fn(() => `blob:photo-${++n}`);
  globalThis.URL.revokeObjectURL = vi.fn();
  openSpy = vi.fn(() => null);
  window.open = openSpy as unknown as typeof window.open;
  action.setChatImageConsentAction.mockReset();
  nav.push.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      createElement(HomeSearchComposer, {
        imageChat: true,
        imageEntryAvailable: true,
        imageConsent: false,
        chatInNewTab: true,
      }),
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const form = () => host.querySelector("form") as HTMLFormElement;
const preview = () => form().querySelector<HTMLImageElement>(":scope > div > img");
const bubble = () => document.querySelector('[role="dialog"][aria-modal="false"]');

function pickPhoto() {
  const input = form().querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("dosya girdisi yok");
  const file = new File([new Uint8Array([137, 80, 78, 71])], "canta.png", { type: "image/png" });
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  act(() => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function clickButton(label: string) {
  const el = [...document.querySelectorAll("button")].find(
    (b) => b.textContent === label || b.getAttribute("aria-label") === label,
  );
  if (!el) throw new Error(`dugme yok: ${label}`);
  act(() => el.click());
}

describe("ana sayfa: riza bekleyen fotograf", () => {
  it("kutunun sol ustunde yerel onizleme olarak gorunur ve izin balonu acilir", () => {
    pickPhoto();
    expect(preview()?.getAttribute("src")).toMatch(/^blob:photo-/);
    expect(preview()?.getAttribute("alt")).toBe(IMAGE_CHAT_COPY.previewAlt);
    expect(bubble()).not.toBeNull();
    expect(bubble()?.textContent).toContain(COPY.title);
  });

  it("izin verilmeden gonderilemez: metin + fotografla Gonder hicbir sey acmaz/gondermez", () => {
    pickPhoto();
    const submit = form().querySelector<HTMLButtonElement>('button[type="submit"]');
    expect(submit?.disabled).toBe(true);
    const textarea = form().querySelector("textarea") as HTMLTextAreaElement;
    textarea.value = "siyah canta";
    act(() => form().requestSubmit());
    expect(openSpy).not.toHaveBeenCalled();
    expect(nav.push).not.toHaveBeenCalled();
    expect(action.setChatImageConsentAction).not.toHaveBeenCalled();
    expect(bubble()).not.toBeNull();
    expect(document.activeElement?.tagName).toBe("H2");
  });

  it("carpi fotografi ve balonu kaldirir; kayit yazilmaz", () => {
    pickPhoto();
    clickButton(IMAGE_CHAT_COPY.removeLabel);
    expect(preview()).toBeNull();
    expect(bubble()).toBeNull();
    expect(action.setChatImageConsentAction).not.toHaveBeenCalled();
  });

  it("Vazgec fotografi ve balonu kaldirir", () => {
    pickPhoto();
    clickButton(COPY.decline);
    expect(preview()).toBeNull();
    expect(bubble()).toBeNull();
  });

  it("izin verilince balon kapanir, fotograf kutuda kalir", async () => {
    action.setChatImageConsentAction.mockResolvedValue({ status: "saved" });
    pickPhoto();
    const accept = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === COPY.accept,
    );
    await act(async () => accept?.click());
    expect(action.setChatImageConsentAction).toHaveBeenCalledWith(true);
    expect(bubble()).toBeNull();
    expect(form().querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
    expect(preview()).not.toBeNull();
    expect(openSpy).not.toHaveBeenCalled();
  });

  it("baglanti ve gorsel ikonlari yerinde kalir (mevcut islevler)", () => {
    expect(form().querySelector(`button[aria-label="${HOME_COPY.heroLinkLabel}"]`)).not.toBeNull();
    expect(form().querySelector(`button[aria-label="${HOME_COPY.heroImageLabel}"]`)).not.toBeNull();
  });
});
