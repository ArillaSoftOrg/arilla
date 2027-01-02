// @vitest-environment jsdom
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const read = vi.fn();
const write = vi.fn();
const track = vi.fn();
vi.mock("./actions.ts", () => ({ readSavedIdsAction: read, setSavedAction: write }));
vi.mock("../lib/track-event.ts", () => ({ trackEvent: track }));
vi.mock("../login-gate-modal-client.tsx", () => ({
  LoginGateModal: ({ title }: { title: string }) => createElement("dialog", null, title),
}));

const { SaveHeart, SavedProductsProvider } = await import("./saved-products.tsx");

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  read.mockReset().mockResolvedValue([2]);
  write.mockReset().mockResolvedValue("ok");
  track.mockReset();
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

async function render(signedIn: boolean) {
  await act(async () => {
    root.render(
      createElement(
        SavedProductsProvider,
        { signedIn } as ComponentProps<typeof SavedProductsProvider>,
        createElement(SaveHeart, { productId: 1, title: "Bir" }),
        createElement(SaveHeart, { productId: 2, title: "İki" }),
      ),
    );
  });
  await act(async () => {
    await vi.runAllTimersAsync();
  });
}
const buttons = () => [...container.querySelectorAll("button")];
const click = (index: number) => act(async () => buttons()[index]?.click());

describe("kart favori kalbi", () => {
  it("asks for all cards in one request and marks the saved one", async () => {
    await render(true);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith([1, 2]);
    expect(buttons().map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
  });

  it("saves and removes with the existing events", async () => {
    await render(true);
    await click(0);
    expect(write).toHaveBeenLastCalledWith(1, true);
    expect(buttons()[0]?.getAttribute("aria-pressed")).toBe("true");
    await click(1);
    expect(write).toHaveBeenLastCalledWith(2, false);
    expect(track.mock.calls.map((call) => call[0])).toEqual(["save_item", "remove_saved_item"]);
  });

  it("keeps the previous state and says so when saving fails", async () => {
    write.mockRejectedValue(new Error("down"));
    await render(true);
    await click(0);
    expect(buttons()[0]?.getAttribute("aria-pressed")).toBe("false");
    expect(container.textContent).toContain("Kaydetme tamamlanamadı");
  });

  it("makes no request for a guest and opens sign-in only on press", async () => {
    await render(false);
    expect(read).not.toHaveBeenCalled();
    expect(container.querySelector("dialog")).toBeNull();
    await click(0);
    expect(container.querySelector("dialog")?.textContent).toContain("giriş yap");
    expect(write).not.toHaveBeenCalled();
  });
});
