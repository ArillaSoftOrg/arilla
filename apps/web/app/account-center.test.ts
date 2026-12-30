// @vitest-environment jsdom
/**
 * Karar 0378 (hesap merkezi): gezinme etkin bölümü işaretler ve alt sayfada geri bağlantısı verir;
 * hesap silme onaysız başlamaz; oturum listesinde mevcut oturum bir kez "Mevcut oturum" olarak
 * etiketlenir ve sonlandırma düğmesi yalnız diğer oturumlardadır.
 */
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/hesap" }));
const actions = vi.hoisted(() => ({ deleteAccount: vi.fn() }));

vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ refresh: vi.fn() }),
  unstable_rethrow: () => {},
}));
vi.mock("./cikis-actions.ts", () => ({ logoutAction: vi.fn() }));
vi.mock("./hesap/actions.ts", () => ({
  deleteAccountAction: actions.deleteAccount,
  logoutAllDevicesAction: vi.fn(),
}));
vi.mock("./hesap/oturumlar/actions.ts", () => ({
  revokeSessionAction: vi.fn(),
  revokeOtherSessionsAction: vi.fn(),
}));

import { AccountNavClient } from "./hesap/account-nav-client.tsx";
import { DeleteAccountZoneClient } from "./hesap/delete-account-zone-client.tsx";
import { numberSameNames } from "./hesap/oturumlar/session-names.ts";
import { SessionsClient } from "./hesap/oturumlar/sessions-client.tsx";

let host: HTMLDivElement;
let root: Root;

// jsdom modal <dialog> uygulamaz.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  actions.deleteAccount.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = (element: ReactElement) => act(() => root.render(element));
const buttons = (label: string) =>
  [...host.querySelectorAll("button")].filter((b) => b.textContent === label);

describe("hesap gezinmesi", () => {
  const identity = { name: "Deneme", email: "d@example.test", initial: "D", avatarUrl: null };
  const back = () =>
    [...host.querySelectorAll(":scope > a")].find((a) => a.textContent === "Hesabım");

  it("genel bakışta geri bağlantısı ve sütunda kimlik yoktur", () => {
    nav.pathname = "/hesap";
    render(createElement(AccountNavClient, { identity }));
    expect(back()).toBeUndefined();
    expect(host.textContent).not.toContain("d@example.test");
    expect(host.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe("/hesap");
  });

  it("alt sayfada yalnız o bölüm etkindir ve geri bağlantısı vardır", () => {
    nav.pathname = "/hesap/oturumlar";
    render(createElement(AccountNavClient, { identity }));
    expect(back()?.getAttribute("href")).toBe("/hesap");
    const current = host.querySelectorAll('[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0]?.getAttribute("href")).toBe("/hesap/oturumlar");
  });
});

describe("hesap silme bölümü", () => {
  it("ilk tık yalnız onayı açar; vazgeçmek silmez", async () => {
    render(createElement(DeleteAccountZoneClient));
    expect(host.querySelector('[role="alertdialog"]')).toBeNull();
    await act(async () => buttons("Hesabı sil")[0]?.click());
    expect(host.querySelector('[role="alertdialog"]')?.textContent).toContain(
      "Bu işlem geri alınamaz.",
    );
    await act(async () => buttons("Vazgeç")[0]?.click());
    expect(host.querySelector('[role="alertdialog"]')).toBeNull();
    expect(actions.deleteAccount).not.toHaveBeenCalled();
  });

  it("pencere açıkken kaydırma kilitlenir, Escape kapatır ve odak düğmeye döner", async () => {
    render(createElement(DeleteAccountZoneClient));
    const trigger = buttons("Hesabı sil")[0];
    await act(async () => trigger?.click());
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.activeElement?.textContent).toBe("Vazgeç");
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(host.querySelector('[role="alertdialog"]')).toBeNull();
    expect(document.documentElement.style.overflow).toBe("");
    expect(document.activeElement).toBe(trigger);
    expect(actions.deleteAccount).not.toHaveBeenCalled();
  });
});

describe("oturum listesi", () => {
  const row = (ref: string, current: boolean) => ({
    ref,
    current,
    icon: "laptop" as const,
    name: "Safari · Bilgisayar",
    lastUsed: "1 Ara 2026 10:00",
    signedIn: "1 Ara 2026 09:00",
  });

  it("mevcut oturum tek başlık altında durur ve sonlandırılamaz", () => {
    render(
      createElement(SessionsClient, {
        sessions: [row("a", true), row("b", false)],
        confirmation: "none",
      }),
    );
    expect(host.textContent?.split("Mevcut oturum")).toHaveLength(2);
    expect(buttons("Sonlandır")).toHaveLength(1);
    expect(buttons("Diğer tüm cihazlardan çıkış yap")).toHaveLength(1);
  });

  it("onay penceresi cihaz adını, iki zamanı ve etkisini gösterir", async () => {
    render(
      createElement(SessionsClient, {
        sessions: [row("a", true), row("b", false), row("c", false)],
        confirmation: "none",
      }),
    );
    const dialog = () => host.querySelector('[role="alertdialog"]')?.textContent ?? "";
    await act(async () => buttons("Sonlandır")[0]?.click());
    for (const part of ["Safari · Bilgisayar", "1 Ara 2026 10:00", "1 Ara 2026 09:00"]) {
      expect(dialog()).toContain(part);
    }
    await act(async () => buttons("Vazgeç")[0]?.click());
    await act(async () => buttons("Diğer tüm cihazlardan çıkış yap")[0]?.click());
    expect(dialog()).toContain("Diğer 2 oturum sonlandırılır");
    await act(async () => buttons("Vazgeç")[0]?.click());
    await act(async () => buttons("Tüm oturumları sonlandır")[0]?.click());
    expect(dialog()).toContain("Açık 3 oturumun tamamı sonlandırılır");
  });

  it("aynı adlı oturumlar giriş sırasına göre numaralanır", () => {
    const named = numberSameNames(
      [{ name: "Chrome" }, { name: "Safari" }, { name: "Chrome" }],
      [2, 1, 1].map((hour) => ({ signedInAt: new Date(2026, 0, 1, hour) })),
    );
    expect(named.map((r) => r.name)).toEqual(["Chrome (2)", "Safari", "Chrome (1)"]);
  });

  it("tek oturumda toplu 'diğerleri' düğmesi yoktur", () => {
    render(createElement(SessionsClient, { sessions: [row("a", true)], confirmation: "none" }));
    expect(host.textContent).toContain("Başka açık oturumun yok.");
    expect(buttons("Diğer tüm cihazlardan çıkış yap")).toHaveLength(0);
    expect(buttons("Tüm oturumları sonlandır")).toHaveLength(1);
  });
});
