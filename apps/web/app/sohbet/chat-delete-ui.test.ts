// @vitest-environment jsdom
/**
 * Karar 0367: sohbet silme onayı. Onaysız silinmez; hata anlaşılır mesajla gösterilir; açık sohbet
 * silinince ana sayfaya dönülür; Kütüphane paneli onay sırasında kapanmaz.
 */
import { LibraryMenu } from "@arilla/ui";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const action = vi.hoisted(() => vi.fn());
vi.mock("./delete-action.ts", () => ({ deleteConversationAction: action }));

import { CHAT_DELETE_COPY as COPY, LIBRARY_COPY } from "../kutuphane/library-copy.ts";
import { ChatDeleteButton } from "./chat-delete-button.tsx";

const ID = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

let host: HTMLDivElement;
let root: Root;
let chats: { id: string; title: string; at: string; imageUrl: null }[];
const replace = vi.fn();

function stubLocation(href: string) {
  const url = new URL(href);
  vi.stubGlobal("location", {
    href: url.href,
    origin: url.origin,
    pathname: url.pathname,
    search: url.search,
    replace,
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom <dialog> modal API'sini tasimaz.
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  Element.prototype.scrollTo = () => undefined;
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  chats = [
    { id: ID, title: "Kışlık mont", at: new Date().toISOString(), imageUrl: null },
    { id: OTHER, title: "Kulaklık", at: new Date().toISOString(), imageUrl: null },
  ];
  vi.stubGlobal("fetch", async () => ({
    ok: true,
    json: async () => ({
      page: 1,
      pageCount: 1,
      total: chats.length,
      categories: [],
      items: chats,
    }),
  }));
  stubLocation("http://localhost/");
  action.mockReset();
  replace.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const dialog = () => host.querySelector('[role="alertdialog"]');
const alertText = () => host.querySelector('[role="alert"]')?.textContent ?? "";

function button(label: string, scope: ParentNode = host): HTMLButtonElement {
  const found = [...scope.querySelectorAll("button")].find(
    (b) => b.getAttribute("aria-label") === label || b.textContent === label,
  );
  if (!found) throw new Error(`düğme yok: ${label}`);
  return found;
}
const click = async (label: string, scope?: ParentNode) => {
  await act(async () => button(label, scope).click());
};
const inDialog = (label: string) => click(label, dialog() as Element);
const escapeDialog = async () => {
  await act(async () => {
    dialog()?.dispatchEvent(new Event("cancel", { cancelable: true }));
  });
};

describe("açık sohbet çubuğu", () => {
  beforeEach(async () => {
    await act(async () => root.render(createElement(ChatDeleteButton, { conversationId: ID })));
    await click(COPY.open);
  });

  it("onaysız silmez; Vazgeç ve Escape kapatır", async () => {
    expect(dialog()?.textContent).toContain("Bu işlem geri alınamaz.");
    await inDialog(COPY.cancel);
    expect(dialog()).toBeNull();
    await click(COPY.open);
    await escapeDialog();
    expect(dialog()).toBeNull();
    expect(action).not.toHaveBeenCalled();
  });

  it("silinince ana sayfaya döner", async () => {
    action.mockResolvedValue({ status: "deleted" });
    await inDialog(COPY.confirm);
    expect(action).toHaveBeenCalledWith(ID);
    expect(replace).toHaveBeenCalledWith("/");
  });

  it("sürerken düğmeler kapalıdır ve Escape kapatmaz", async () => {
    let finish: (value: { status: string }) => void = () => undefined;
    action.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await inDialog(COPY.confirm);
    expect(button(COPY.pending).disabled).toBe(true);
    expect(button(COPY.cancel).disabled).toBe(true);
    await escapeDialog();
    expect(dialog()).not.toBeNull();
    await act(async () => finish({ status: "deleted" }));
    expect(action).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["unavailable", COPY.failed],
    ["unauthorized", COPY.signedOut],
  ])("%s: mesaj gösterir, ekranda kalır, yeniden denenebilir", async (status, message) => {
    action.mockResolvedValue({ status });
    await inDialog(COPY.confirm);
    expect(alertText()).toBe(message);
    expect(button(COPY.confirm).disabled).toBe(false);
    expect(replace).not.toHaveBeenCalled();
  });

  it("ağ hatası da anlaşılır mesajdır", async () => {
    action.mockRejectedValue(new TypeError("Failed to fetch"));
    await inDialog(COPY.confirm);
    expect(alertText()).toBe(COPY.failed);
  });

  it("sohbet zaten yoksa bunu söyler ve kapatınca ana sayfaya döner", async () => {
    action.mockResolvedValue({ status: "not_found" });
    await inDialog(COPY.confirm);
    expect(alertText()).toBe(COPY.missing);
    await inDialog(COPY.close);
    expect(replace).toHaveBeenCalledWith("/");
  });
});

describe("Kütüphane satırı", () => {
  async function openMenu() {
    await act(async () =>
      root.render(
        createElement(LibraryMenu, { copy: LIBRARY_COPY, deletion: { copy: COPY, action } }),
      ),
    );
    await click(LIBRARY_COPY.trigger);
  }
  const rows = () => host.querySelectorAll("li").length;

  it("onayda sohbetin adı görünür; Escape paneli değil onayı kapatır", async () => {
    await openMenu();
    await click(`${COPY.open}: Kışlık mont`);
    expect(dialog()?.textContent).toContain("Kışlık mont");
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(dialog()).not.toBeNull();
    await escapeDialog();
    expect(dialog()).toBeNull();
    expect(rows()).toBe(2);
    expect(action).not.toHaveBeenCalled();
  });

  it("başka sohbet silinince satır gider, ekran değişmez", async () => {
    stubLocation(`http://localhost/?s=${OTHER}`);
    await openMenu();
    action.mockImplementation(async (id: string) => {
      chats = chats.filter((chat) => chat.id !== id);
      return { status: "deleted" };
    });
    await click(`${COPY.open}: Kışlık mont`);
    await inDialog(COPY.confirm);
    expect(action).toHaveBeenCalledWith(ID);
    expect(dialog()).toBeNull();
    expect(rows()).toBe(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it("açık sohbet listeden silinirse ana sayfaya döner", async () => {
    stubLocation(`http://localhost/?s=${ID}`);
    action.mockResolvedValue({ status: "deleted" });
    await openMenu();
    await click(`${COPY.open}: Kışlık mont`);
    await inDialog(COPY.confirm);
    expect(replace).toHaveBeenCalledWith("/");
  });

  it("hata olursa satır kalır", async () => {
    action.mockResolvedValue({ status: "unavailable" });
    await openMenu();
    await click(`${COPY.open}: Kışlık mont`);
    await inDialog(COPY.confirm);
    expect(alertText()).toBe(COPY.failed);
    expect(rows()).toBe(2);
  });
});
