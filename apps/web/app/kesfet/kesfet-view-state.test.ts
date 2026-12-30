// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { readScrollY, writeScrollY } from "./kesfet-view-state.ts";

/** /kesfet geri dönüş konumu ve CLS (karar 0365). */
const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

afterEach(() => window.history.replaceState(null, ""));

describe("kaydırma konumu geçmiş kaydında", () => {
  it("kayıt yokken tanımsız döner", () => {
    expect(readScrollY()).toBeUndefined();
  });

  it("yazılan konum okunur ve Next'in kendi alanları korunur", () => {
    window.history.replaceState({ __NA: true, tree: [1] }, "");
    writeScrollY(2396);
    expect(readScrollY()).toBe(2396);
    expect(window.history.state).toMatchObject({ __NA: true, tree: [1] });
  });

  it.each([-5, Number.NaN, "12"])("geçersiz değer (%s) yok sayılır", (value) => {
    window.history.replaceState({ kesfetView: { y: value } }, "");
    expect(readScrollY()).toBeUndefined();
  });

  it("depolama kullanılmaz", () => {
    const source = read("./kesfet-view-state.ts") + read("./kesfet-view-restore.tsx");
    expect(source).not.toMatch(/localStorage\.|sessionStorage\./);
  });
});

describe("stil kuralları (CLS)", () => {
  const css = read("./kesfet.module.css");

  it("ölçülmemiş sayfa ve altbilgi boyanmaz; JS yoksa 2 sn sonra görünür", () => {
    expect(css).toContain(".page[data-kesfet-page]:not([data-settled])");
    expect(css).toContain(":global(footer)");
    expect(css).toContain("animation: kesfet-reveal 0s linear 2s forwards;");
  });

  it("bekleyen ızgara en az bir ekran yer ayırır", () => {
    expect(css).toMatch(/ul\[role="list"\] \{\s*min-height: 100svh;/);
  });

  it("işaret yalnız dolu sayfada vardır, boş durum etkilenmez", () => {
    const view = read("./kesfet-view.tsx");
    expect(view.match(/data-kesfet-page/g)).toHaveLength(1);
    expect(view.indexOf("data-kesfet-page")).toBeGreaterThan(view.indexOf("EmptyState"));
  });
});
