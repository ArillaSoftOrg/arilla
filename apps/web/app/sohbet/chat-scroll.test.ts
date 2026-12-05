import { describe, expect, it } from "vitest";
import {
  distanceFromBottom,
  keyboardInsetPx,
  NEAR_BOTTOM_PX,
  shouldAutoScroll,
} from "./chat-scroll.ts";

describe("distanceFromBottom", () => {
  it("is the remaining scroll distance, never negative", () => {
    expect(distanceFromBottom(2000, 1000, 800)).toBe(200);
    expect(distanceFromBottom(2000, 1200, 800)).toBe(0);
    expect(distanceFromBottom(1000, 400, 800)).toBe(0); // iOS aşırı kaydırma
  });
});

describe("shouldAutoScroll", () => {
  it("scrolls when the user just sent a message or the page opens", () => {
    expect(shouldAutoScroll({ userJustSent: true, initial: false })).toBe(true);
    expect(shouldAutoScroll({ userJustSent: false, initial: true })).toBe(true);
  });
  it("never follows an arriving answer", () => {
    expect(shouldAutoScroll({ userJustSent: false, initial: false })).toBe(false);
  });
});

describe("keyboardInsetPx", () => {
  it("is zero without a keyboard and for sub-pixel noise", () => {
    expect(keyboardInsetPx(800, { height: 800, offsetTop: 0 })).toBe(0);
    expect(keyboardInsetPx(800, { height: 799.5, offsetTop: 0 })).toBe(0);
  });
  it("is the space the keyboard covers", () => {
    expect(keyboardInsetPx(800, { height: 480, offsetTop: 0 })).toBe(320);
  });
  it("accounts for the visual viewport being scrolled (iOS pan)", () => {
    expect(keyboardInsetPx(800, { height: 480, offsetTop: 100 })).toBe(220);
  });
  it("never goes negative (pinch zoom, URL bar collapse)", () => {
    expect(keyboardInsetPx(800, { height: 820, offsetTop: 0 })).toBe(0);
  });
});
