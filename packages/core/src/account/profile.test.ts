import { expect, it } from "vitest";
import { cleanDisplayName, DISPLAY_NAME_MAX } from "./profile.ts";

it("adi temizler: satir sonu, gorunmez karakter ve uzunluk", () => {
  expect(cleanDisplayName("  Deniz\n\u200b Su ")).toBe("Deniz Su");
  expect(cleanDisplayName("\u200b \n")).toBe("");
  expect(cleanDisplayName(12)).toBe("");
  expect(cleanDisplayName("a".repeat(200))).toHaveLength(DISPLAY_NAME_MAX);
});
