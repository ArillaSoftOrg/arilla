import { describe, expect, it } from "vitest";
import { decodeHtmlEntities } from "./decode-entities.ts";

describe("decodeHtmlEntities", () => {
  it("adlandırılmış ve sayısal varlıkları çözer", () => {
    expect(decodeHtmlEntities("Levi&#39;s &amp; Co")).toBe("Levi's & Co");
    expect(decodeHtmlEntities("A&#x27;B &quot;x&quot;")).toBe('A\'B "x"');
  });
  it("çift kodlamayı çözer, üçüncü kata inmez", () => {
    expect(decodeHtmlEntities("Tom &amp;#39;s")).toBe("Tom 's");
    expect(decodeHtmlEntities("&amp;amp;amp;")).toBe("&amp;");
  });
  it("bilinmeyen ve geçersiz varlıkları olduğu gibi bırakır", () => {
    expect(decodeHtmlEntities("a &foo; b &#0; c & d")).toBe("a &foo; b &#0; c & d");
  });
  it("etiket üretmez: sonuç düz metindir", () => {
    expect(decodeHtmlEntities("&lt;b&gt;")).toBe("<b>");
  });
});
