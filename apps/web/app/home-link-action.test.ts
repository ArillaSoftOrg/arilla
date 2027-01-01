// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
}));

import { HOME_COPY } from "./home-copy.ts";
import { HomeSearchComposer } from "./home-search-composer-client.tsx";

/**
 * Ana sayfa kapsul kutusu: "Ürün bağlantısı ekle" yeni bir akis acmaz; kutuya odaklanir ve bos
 * kutuda yer tutucuyu baglanti ipucuna cevirir. Yapistirilan baglanti mevcut `routeProductLinks`
 * kuralindan gecer (gonderim davranisi degismez). Pano okunmaz.
 */
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(createElement(HomeSearchComposer, {})));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

function textarea(): HTMLTextAreaElement {
  const el = host.querySelector("textarea");
  if (!el) throw new Error("textarea yok");
  return el;
}

function linkButton(): HTMLButtonElement {
  const el = host.querySelector<HTMLButtonElement>(
    `button[aria-label="${HOME_COPY.heroLinkLabel}"]`,
  );
  if (!el) throw new Error("baglanti dugmesi yok");
  return el;
}

describe("ana sayfa baglanti dugmesi", () => {
  it("bos kutuda odaklanir ve yer tutucuyu baglanti ipucuna cevirir", () => {
    expect(textarea().placeholder).toBe(HOME_COPY.heroPlaceholder);
    act(() => linkButton().click());
    expect(document.activeElement).toBe(textarea());
    expect(textarea().placeholder).toBe(HOME_COPY.heroLinkPlaceholder);
  });

  it("dolu kutuda metne dokunmaz, imleci sona tasir", () => {
    textarea().value = "siyah mont";
    act(() => linkButton().click());
    expect(textarea().value).toBe("siyah mont");
    expect(textarea().selectionStart).toBe("siyah mont".length);
    expect(textarea().placeholder).toBe(HOME_COPY.heroPlaceholder);
  });

  it("panoyu okumaz", () => {
    const readText = vi.fn(async () => "https://example.com/urun");
    Object.defineProperty(navigator, "clipboard", { value: { readText }, configurable: true });
    act(() => linkButton().click());
    expect(readText).not.toHaveBeenCalled();
  });

  it("yapistirilan urun baglantisi mevcut kok cozumleme rotasina gider", () => {
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign });
    textarea().value = "https://www.trendyol.com/marka/urun-p-123";
    const form = host.querySelector("form");
    if (!form) throw new Error("form yok");
    act(() => form.requestSubmit());
    expect(assign).toHaveBeenCalledWith(
      `/${encodeURIComponent("https://www.trendyol.com/marka/urun-p-123")}`,
    );
  });
});

describe("sohbet linki acik hesap (karar 0334)", () => {
  function submit(value: string) {
    act(() =>
      root.render(createElement(HomeSearchComposer, { linkChat: true, startChat: () => {} })),
    );
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign });
    textarea().value = value;
    const form = host.querySelector("form");
    if (!form) throw new Error("form yok");
    act(() => form.requestSubmit());
    return assign;
  }

  it("tek basina link link sayfasina gitmez, sohbete gonderilir", () => {
    expect(submit("https://www.trendyol.com/marka/urun-p-123")).not.toHaveBeenCalled();
  });

  it("mesaj sinirini asan link kesilmemesi icin link rotasina gider", () => {
    expect(submit(`https://www.trendyol.com/${"a".repeat(1100)}-p-123`)).toHaveBeenCalled();
  });
});
