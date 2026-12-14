import { describe, expect, it } from "vitest";
import { anchorQueryToTopic } from "./intent.ts";

describe("anchorQueryToTopic", () => {
  it("restores the product when the query collapsed to the answer", () => {
    expect(anchorQueryToTopic("oyuncu", "Laptop soğutucu")).toBe("Laptop soğutucu oyuncu");
  });

  it("keeps a query that still names the product", () => {
    expect(anchorQueryToTopic("oyuncu laptop soğutucu", "Laptop soğutucu")).toBe(
      "oyuncu laptop soğutucu",
    );
    expect(anchorQueryToTopic("soğutucu pedi", "Laptop soğutucu")).toBe("soğutucu pedi");
  });

  it("does nothing without content words in the topic", () => {
    expect(anchorQueryToTopic("oyuncu", "bir şey")).toBe("oyuncu");
  });
});
