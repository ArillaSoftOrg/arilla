import { describe, expect, it } from "vitest";
import { SESSION_ABSOLUTE_MAX_MS, sessionWindowMs } from "./session-lifetime.ts";

const DAY = 24 * 60 * 60 * 1000;

describe("sessionWindowMs", () => {
  it("defaults to 90 days with a 180 day absolute ceiling", () => {
    expect(sessionWindowMs({})).toBe(90 * DAY);
    expect(SESSION_ABSOLUTE_MAX_MS).toBe(180 * DAY);
  });

  it.each([
    ["", 90],
    ["abc", 90],
    ["0", 90],
    ["-5", 90],
    ["30", 30],
    ["400", 180],
  ])("SESSION_TTL_DAYS=%j -> %i days", (raw, days) => {
    expect(sessionWindowMs({ SESSION_TTL_DAYS: raw })).toBe(days * DAY);
  });
});
