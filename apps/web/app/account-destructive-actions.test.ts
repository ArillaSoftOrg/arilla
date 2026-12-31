// @vitest-environment jsdom
/**
 * Geri alınamaz hesap işlemleri: "Geçmişi sil" onaysız silmez; iki işlem de beklenmeyen hatada
 * mesaj gösterir ve düğmeleri açık bırakır; yönlendirme (redirect) hata sanılmaz.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ refresh: vi.fn(), rethrown: [] as unknown[] }));
const actions = vi.hoisted(() => ({ clearHistory: vi.fn(), deleteAccount: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: nav.refresh }),
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") {
      nav.rethrown.push(error);
      throw error;
    }
  },
}));
vi.mock("./gecmis/actions.ts", () => ({ clearHistoryAction: actions.clearHistory }));
vi.mock("./hesap/actions.ts", () => ({ deleteAccountAction: actions.deleteAccount }));

import { ClearHistoryButtonClient } from "./gecmis/clear-history-button-client.tsx";
import { DeleteAccountConfirmClient } from "./hesap/delete-account-button-client.tsx";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  nav.refresh.mockReset();
  nav.rethrown.length = 0;
  actions.clearHistory.mockReset();
  actions.deleteAccount.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const dialog = () => host.querySelector('[role="alertdialog"]');
/** Onay düğmesi tetikleyiciyle aynı adı taşır: pencerenin içinde aranır. */
const confirmButton = () => dialog()?.querySelector<HTMLButtonElement>('button[type="submit"]');
const alertText = () => host.querySelector('[role="alert"]')?.textContent ?? "";

function button(label: string): HTMLButtonElement {
  const found = [...host.querySelectorAll("button")].find((b) => b.textContent === label);
  if (!found) throw new Error(`düğme yok: ${label}`);
  return found;
}
const click = async (label: string) => {
  await act(async () => button(label).click());
};

// jsdom modal <dialog> uygulamaz.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};

describe("Geçmişi sil", () => {
  beforeEach(() => act(() => root.render(createElement(ClearHistoryButtonClient))));

  it("ilk tık yalnız onayı açar; vazgeçmek ve Esc hiçbir şey silmez", async () => {
    await click("Geçmişi sil");
    expect(dialog()?.textContent).toContain("Bu işlem geri alınamaz.");
    await click("Vazgeç");
    expect(dialog()).toBeNull();
    await click("Geçmişi sil");
    act(() => {
      dialog()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(dialog()).toBeNull();
    expect(actions.clearHistory).not.toHaveBeenCalled();
  });

  it("onay siler ve listeyi yeniler", async () => {
    actions.clearHistory.mockResolvedValue(undefined);
    await click("Geçmişi sil");
    await act(async () => confirmButton()?.click());
    expect(actions.clearHistory).toHaveBeenCalledTimes(1);
    expect(nav.refresh).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
  });

  it("başarısız işlem mesaj gösterir ve yeniden denenebilir", async () => {
    actions.clearHistory.mockRejectedValue(new Error("db"));
    await click("Geçmişi sil");
    await act(async () => confirmButton()?.click());
    expect(alertText()).toContain("Geçmişin silinemedi");
    expect(confirmButton()?.textContent).toBe("Geçmişi sil");
    expect(confirmButton()?.disabled).toBe(false);
    expect(button("Vazgeç").disabled).toBe(false);
    expect(nav.refresh).not.toHaveBeenCalled();
  });
});

describe("Hesabı sil onayı", () => {
  beforeEach(() =>
    act(() => root.render(createElement(DeleteAccountConfirmClient, { onCancel: () => {} }))),
  );

  it("beklenmeyen hatada mesaj gösterir, düğmeler kilitli kalmaz", async () => {
    actions.deleteAccount.mockRejectedValue(new Error("db"));
    await click("Hesabımı sil");
    expect(alertText()).toContain("Hesabın silinemedi");
    expect(button("Hesabımı sil").disabled).toBe(false);
    expect(button("Vazgeç").disabled).toBe(false);
  });

  it("başarıdaki yönlendirme hata mesajına çevrilmez", async () => {
    actions.deleteAccount.mockRejectedValue(new Error("NEXT_REDIRECT"));
    // React, olay işleyicisinden kaçan yönlendirmeyi süreç düzeyinde bildirir.
    const swallow = () => {};
    process.on("unhandledRejection", swallow);
    await click("Hesabımı sil");
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off("unhandledRejection", swallow);
    expect(nav.rethrown).toHaveLength(1);
    expect(alertText()).toBe("");
  });
});
