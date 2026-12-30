/**
 * Safari regresyonu (ürün sayfası galerisi): yüksekliği `aspect-ratio`'dan gelen bir flex
 * çerçevede akış içi görselin yüzde `max-height` değeri WebKit'te çözülmez ve dikey görsel
 * kırpılır. Depoda tarayıcı testi CI'da koşmadığı için düzeni CSS sözleşmesi korur.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./product-page.module.css", import.meta.url), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);
const rule = (selector: string) =>
  css.match(new RegExp(`(?:^|\\n)\\.${selector} \\{([^}]*)\\}`))?.[1] ?? "";

describe("ürün galerisi çerçevesi", () => {
  it("bounds the image by the frame box, not by an in-flow percentage height", () => {
    expect(rule("mediaFrame")).toContain("position: relative");
    const image = rule("image");
    expect(image).toContain("position: absolute");
    expect(image).toContain("inset: 0");
    expect(image).toContain("max-height: calc(100% - 2 * var(--media-inset))");
    expect(image).toContain("max-width: calc(100% - 2 * var(--media-inset))");
  });

  it("keeps the aspect ratio and never upscales", () => {
    const image = rule("image");
    expect(image).toContain("object-fit: contain");
    expect(image).toContain("width: auto");
    expect(image).toContain("height: auto");
  });
});
