import { describe, expect, it } from "vitest";
import { distanceFromBottom, keyboardInsetPx, shouldAutoScroll } from "./chat-scroll.ts";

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

import { replyAnchorDelta } from "./chat-scroll.ts";

describe("replyAnchorDelta", () => {
  const base = { viewportHeight: 800, dockHeight: 120 };
  it("does nothing when the user message and the reply start are already visible", () => {
    expect(replyAnchorDelta({ ...base, userTop: 300, replyTop: 380 })).toBeNull();
  });
  it("aligns the user message under the header when the reply start is off screen", () => {
    expect(replyAnchorDelta({ ...base, userTop: 640, replyTop: 720 })).toBe(640 - 72);
  });
  it("brings a user message that scrolled above the header back into view", () => {
    expect(replyAnchorDelta({ ...base, userTop: -200, replyTop: 100 })).toBe(-272);
  });
  it("never targets the end of the page", () => {
    const delta = replyAnchorDelta({ ...base, userTop: 500, replyTop: 4000 });
    expect(delta).toBe(500 - 72);
  });
});

import {
  INITIAL_SETTLE_MAX_MS,
  INITIAL_SETTLE_QUIET_MS,
  shouldFollowInitialLayout,
} from "./chat-scroll.ts";

describe("shouldFollowInitialLayout (karar 0201 §2, issue #737)", () => {
  it("follows the growing layout on a fresh open or reload at the top", () => {
    expect(shouldFollowInitialLayout({ navigationType: "navigate", scrollY: 0 })).toBe(true);
    expect(shouldFollowInitialLayout({ navigationType: "reload", scrollY: 0 })).toBe(true);
    expect(shouldFollowInitialLayout({ navigationType: undefined, scrollY: 0 })).toBe(true);
  });
  it("leaves the position to the browser on back/forward", () => {
    expect(shouldFollowInitialLayout({ navigationType: "back_forward", scrollY: 0 })).toBe(false);
    expect(shouldFollowInitialLayout({ navigationType: "back_forward", scrollY: 640 })).toBe(false);
  });
  it("does not fight a position that is already restored", () => {
    expect(shouldFollowInitialLayout({ navigationType: "navigate", scrollY: 300 })).toBe(false);
  });
  it("is bounded: quiet window is shorter than the hard cap", () => {
    expect(INITIAL_SETTLE_QUIET_MS).toBeGreaterThan(0);
    expect(INITIAL_SETTLE_QUIET_MS).toBeLessThan(INITIAL_SETTLE_MAX_MS);
  });
});
