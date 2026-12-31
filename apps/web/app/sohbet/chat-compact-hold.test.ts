import { describe, expect, it } from "vitest";
import {
  HOLD_RELEASE_IDLE_MS,
  phaseOnCompactChange,
  shouldReleaseHold,
} from "./chat-compact-results.ts";

describe("phaseOnCompactChange (karar 0383)", () => {
  it("kompakt olmayan blok tam kalır", () => {
    expect(phaseOnCompactChange({ compact: false, inView: true, focusWithin: false })).toBe("full");
    expect(phaseOnCompactChange({ compact: false, inView: false, focusWithin: true })).toBe("full");
  });

  it("görünümdeki blok tutulur", () => {
    expect(phaseOnCompactChange({ compact: true, inView: true, focusWithin: false })).toBe("hold");
  });

  it("odak bloğun içindeyse görünümde olmasa da tutulur (odaklı öğe DOM'dan kalkmaz)", () => {
    expect(phaseOnCompactChange({ compact: true, inView: false, focusWithin: true })).toBe("hold");
  });

  it("görünümde olmayan blok hemen kompakt olur", () => {
    expect(phaseOnCompactChange({ compact: true, inView: false, focusWithin: false })).toBe(
      "compact",
    );
  });
});

describe("shouldReleaseHold", () => {
  it("yalnız görünümden çıkmış ve odağı içermeyen blok bırakılır", () => {
    expect(shouldReleaseHold({ inView: false, focusWithin: false })).toBe(true);
    expect(shouldReleaseHold({ inView: true, focusWithin: false })).toBe(false);
    expect(shouldReleaseHold({ inView: false, focusWithin: true })).toBe(false);
    expect(shouldReleaseHold({ inView: true, focusWithin: true })).toBe(false);
  });

  it("bırakma gecikmesi kaydırma durulmasını bekler", () => {
    expect(HOLD_RELEASE_IDLE_MS).toBeGreaterThanOrEqual(100);
    expect(HOLD_RELEASE_IDLE_MS).toBeLessThanOrEqual(300);
  });
});
