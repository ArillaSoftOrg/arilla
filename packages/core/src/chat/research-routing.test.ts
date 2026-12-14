import { describe, expect, it } from "vitest";
import { asksExternalInfo } from "./research.ts";

describe("asksExternalInfo", () => {
  it("flags explicit requests for outside sources", () => {
    expect(asksExternalInfo("Ürünün haricî incelemelerini araştır")).toBe(true);
    expect(asksExternalInfo("Kullanıcı yorumları nasıl?")).toBe(true);
    expect(asksExternalInfo("internette ne diyorlar")).toBe(true);
  });

  it("does not flag questions about the shown products", () => {
    expect(asksExternalInfo("İlk önerdiğin neden daha iyi?")).toBe(false);
    expect(asksExternalInfo("İkinci ürünün farkı ne?")).toBe(false);
    expect(asksExternalInfo("Daha ucuz alternatif göster")).toBe(false);
    expect(asksExternalInfo("Önceki ürüne dön")).toBe(false);
  });
});
