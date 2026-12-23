import { describe, expect, it } from "vitest";
import {
  type DescriptionDocument,
  type DescriptionElement,
  readSellerDescription,
} from "./trendyol-description.ts";

function el(
  text: string,
  over: Partial<DescriptionElement> = {},
): DescriptionElement & {
  clicks: number;
} {
  const self = {
    textContent: text,
    innerHTML: "",
    clicks: 0,
    getAttribute: () => "false",
    click() {
      self.clicks += 1;
    },
    ...over,
  };
  return self;
}

const noWait = async () => {};

describe("seller description reader (decision 0286)", () => {
  it("returns the description without any click when it is already in the DOM", async () => {
    const content = el("", { innerHTML: "<p>Hazır açıklama</p>" });
    const doc: DescriptionDocument = {
      querySelector: (s) => (s === ".content-description-content" ? content : null),
      querySelectorAll: () => [],
    };
    expect(await readSellerDescription(doc, noWait)).toBe("<p>Hazır açıklama</p>");
  });

  it("clicks the description tab exactly once, then reads the panel", async () => {
    const tab = el("Ürün Açıklaması");
    const other = el("Soru & Cevap9");
    const content = el("", { innerHTML: "" });
    let polls = 0;
    const doc: DescriptionDocument = {
      querySelector: (s) => {
        if (s !== ".content-description-content") return null;
        return tab.clicks > 0 && polls++ > 1
          ? Object.assign(content, { innerHTML: "<p>Metin</p>" })
          : null;
      },
      querySelectorAll: () => [other, tab],
    };
    expect(await readSellerDescription(doc, noWait)).toBe("<p>Metin</p>");
    expect(tab.clicks).toBe(1);
    expect(other.clicks).toBe(0);
  });

  it("does not click a tab that is already selected", async () => {
    const tab = el("Ürün Açıklaması", { getAttribute: () => "true" });
    const content = el("", { innerHTML: "" });
    let n = 0;
    const doc: DescriptionDocument = {
      querySelector: (s) =>
        s === ".content-description-content" && n++ > 0
          ? Object.assign(content, { innerHTML: "<p>x</p>" })
          : null,
      querySelectorAll: () => [tab],
    };
    expect(await readSellerDescription(doc, noWait)).toBe("<p>x</p>");
    expect(tab.clicks).toBe(0);
  });

  it("returns null and clicks nothing when the product has no description tab", async () => {
    const other = el("Soru & Cevap157");
    const doc: DescriptionDocument = {
      querySelector: () => null,
      querySelectorAll: () => [other],
    };
    expect(await readSellerDescription(doc, noWait)).toBeNull();
    expect(other.clicks).toBe(0);
  });

  it("gives up when the panel never renders", async () => {
    const tab = el("Ürün Açıklaması");
    const doc: DescriptionDocument = { querySelector: () => null, querySelectorAll: () => [tab] };
    expect(await readSellerDescription(doc, noWait)).toBeNull();
    expect(tab.clicks).toBe(1);
  });
});
