// @vitest-environment jsdom
/**
 * Karar 0366: düğmeler sunucunun söylediği durumla açılır ve yeni sunucu durumu geldiğinde
 * (yeniden doğrulama, geri dönüş, silme) ona uyar.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductActionsClient, type ProductActionsClientProps } from "./product-actions-client.tsx";
import { SizeSelectorClient } from "./size-selector-client.tsx";

vi.mock("./actions.ts", () => ({ createAlertAction: vi.fn(), saveItemAction: vi.fn() }));
vi.mock("../../login-gate-modal-client.tsx", () => ({ LoginGateModal: () => null }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(() => act(() => root.unmount()));

const base: ProductActionsClientProps = { productId: 1, isInStock: true, currentPriceTRY: 100 };
const actions = (props: Partial<ProductActionsClientProps>) =>
  act(() => root.render(createElement(ProductActionsClient, { ...base, ...props })));
const labels = () => [...container.querySelectorAll("button")].map((b) => b.textContent);

describe("ürün sayfası düğme durumu", () => {
  it("opens with the saved and alert state of the server", () => {
    actions({ initialSaved: true, initialPriceDropTargetKurus: 9_000 });
    expect(labels()).toEqual(["Kaydedildi", "Alarm kuruldu"]);
    expect(container.textContent).toContain("90 TL altına düşünce haber vereceğiz.");
  });

  it("follows a later server state in both directions", () => {
    actions({});
    expect(labels()).toEqual(["Kaydet", "Fiyat alarmı kur"]);
    actions({ initialSaved: true, initialPriceDropTargetKurus: 9_000 });
    expect(labels()).toEqual(["Kaydedildi", "Alarm kuruldu"]);
    actions({});
    expect(labels()).toEqual(["Kaydet", "Fiyat alarmı kur"]);
  });

  it("names the restock alert when nothing is in stock", () => {
    actions({ isInStock: false, soldOut: true });
    expect(labels()).toEqual(["Kaydet", "Stoğa gelince haber ver"]);
    actions({ isInStock: false, soldOut: true, initialRestockAlert: true });
    expect(labels()).toEqual(["Kaydet", "Alarm kuruldu"]);
  });

  it("lists the size alerts stored on the server", () => {
    act(() =>
      root.render(
        createElement(SizeSelectorClient, {
          productId: 1,
          sizes: [{ sizeNorm: "38", label: "38", available: false }],
          alertedSizes: [{ sizeNorm: "38", label: "38" }],
        }),
      ),
    );
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "38 bedeni gelince haber vereceğiz.",
    );
  });
});
