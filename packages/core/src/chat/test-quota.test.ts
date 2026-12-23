import { describe, expect, it } from "vitest";
import { chatTestQuotaLimits } from "./config.ts";

describe("chatTestQuotaLimits (karar 0299)", () => {
  const env = { CHAT_TEST_QUOTA_USERS: "1, 7", CHAT_TEST_QUOTA_DAILY: "150" };

  it("applies only to listed accounts", () => {
    expect(chatTestQuotaLimits(1, env)).toEqual({ hour: 60, day: 150, week: 750, month: 2250 });
    expect(chatTestQuotaLimits(2, env)).toBeNull();
  });

  it("never opens for everyone on a missing, empty, wildcard or malformed setting", () => {
    for (const bad of [
      {},
      { CHAT_TEST_QUOTA_USERS: "", CHAT_TEST_QUOTA_DAILY: "150" },
      { CHAT_TEST_QUOTA_USERS: "*", CHAT_TEST_QUOTA_DAILY: "150" },
      { CHAT_TEST_QUOTA_USERS: "1" },
      { CHAT_TEST_QUOTA_USERS: "1", CHAT_TEST_QUOTA_DAILY: "abc" },
      { CHAT_TEST_QUOTA_USERS: "1", CHAT_TEST_QUOTA_DAILY: "10" },
    ]) {
      expect(chatTestQuotaLimits(1, bad)).toBeNull();
    }
  });

  it("caps the daily allowance", () => {
    expect(chatTestQuotaLimits(1, { ...env, CHAT_TEST_QUOTA_DAILY: "100000" })?.day).toBe(200);
  });
});
