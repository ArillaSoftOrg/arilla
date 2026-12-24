import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveShoppingDisclosure } from "./live-shopping-disclosure.tsx";

afterEach(() => vi.unstubAllEnvs());

describe("canlı alışveriş aydınlatması: hukuk onayı olmadan yayımlanmaz", () => {
  it("bayrak boş, 'false' ya da 'TRUE' iken görünmez", () => {
    for (const value of ["", "false", "TRUE", "1", " yes "]) {
      vi.stubEnv("LIVE_SHOPPING_LEGAL_APPROVED", value);
      expect(LiveShoppingDisclosure(), `değer=${JSON.stringify(value)}`).toBeNull();
    }
  });

  it("yalnız tam olarak 'true' iken görünür ve sınırları dürüstçe söyler", () => {
    vi.stubEnv("LIVE_SHOPPING_LEGAL_APPROVED", "true");
    const out = LiveShoppingDisclosure();
    expect(out).not.toBeNull();
    const text = JSON.stringify(out);
    expect(text).toContain("SerpApi");
    expect(text).toContain("31 gün");
    expect(text).toContain("30 dakika");
    expect(text).toContain("yenilenmiş");
    // Saklama süresi için henüz karar yok: metin sayı iddia etmez.
    expect(text).not.toMatch(/\d+ (ay|yıl)/);
    expect(text).not.toMatch(/satın al|dupe|ucuz/i);
  });
});
