// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ProductGalleryClient } from "./product-gallery-client.tsx";

/** Karar 0372: dokununca acilan tam ekran gorunum. jsdom'da showModal yok; davranis DOM'dan okunur. */
let host: HTMLDivElement;
let root: Root;

const click = (selector: string) =>
  act(() => (document.querySelector(selector) as HTMLElement).click());
const viewer = () => document.querySelector("dialog");

beforeEach(async () => {
  // @ts-expect-error React'in test bayragi.
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  const images = [1, 2].map((n) => ({
    url: `https://cdn.example/${n}.jpg`,
    width: 800,
    height: 800,
  }));
  await act(async () => root.render(createElement(ProductGalleryClient, { title: "Bot", images })));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("product image viewer", () => {
  it("opens from the main image, zooms, moves between images and closes", async () => {
    expect(viewer()).toBeNull();
    await click('[aria-label^="Tam ekranda"]');
    expect(viewer()?.getAttribute("aria-label")).toBe("Bot: tam ekran görsel");

    await click('[aria-label="Yakınlaştır"]');
    expect(viewer()?.querySelector('[aria-label="Uzaklaştır"]')).not.toBeNull();

    const next = [...document.querySelectorAll("dialog button")].find(
      (b) => b.textContent === "Sonraki",
    ) as HTMLElement;
    await act(async () => next.click());
    expect(viewer()?.querySelector("img")?.getAttribute("src")).toContain("/2.jpg");
    // Yeni gorsel yakinlastirilmamis acilir.
    expect(viewer()?.querySelector('[aria-label="Yakınlaştır"]')).not.toBeNull();

    const close = [...document.querySelectorAll("dialog button")].find(
      (b) => b.textContent === "Kapat",
    ) as HTMLElement;
    await act(async () => close.click());
    expect(viewer()).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });
});
