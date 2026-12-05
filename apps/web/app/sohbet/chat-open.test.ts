import { describe, expect, it } from "vitest";
import { CHAT_TAB_ITEM_CAP, revealPlan, webCardLimit } from "./chat-open.ts";

describe("webCardLimit: catalog + web never exceed the tab cap", () => {
  it("leaves the remaining room", () => {
    expect(webCardLimit(0)).toBe(CHAT_TAB_ITEM_CAP);
    expect(webCardLimit(20)).toBe(10);
    expect(webCardLimit(30)).toBe(0);
    expect(webCardLimit(45)).toBe(0);
  });
});

describe("revealPlan", () => {
  it("shows everything when it fits, otherwise the first cards and a button", () => {
    expect(revealPlan(4, false)).toEqual({ visible: 4, needsButton: false });
    expect(revealPlan(6, false)).toEqual({ visible: 6, needsButton: false });
    expect(revealPlan(30, false)).toEqual({ visible: 6, needsButton: true });
    expect(revealPlan(30, true)).toEqual({ visible: 30, needsButton: true });
    expect(revealPlan(0, false)).toEqual({ visible: 0, needsButton: false });
  });
});
