import { describe, expect, it } from "vitest";
import { chatRetryPlan } from "./chat-retry.ts";

describe("chatRetryPlan", () => {
  it("separates unsaved messages from missing replies", () => {
    for (const kind of ["provider", "network"] as const) {
      expect(chatRetryPlan(kind, "send", false)).toBe("resend");
      expect(chatRetryPlan(kind, "reply", false)).toBe("regenerate");
    }
    expect(chatRetryPlan("send_failed", "send", true)).toBe("resend");
  });

  it("only checks status while a turn is running", () => {
    expect(chatRetryPlan("busy", "send", false)).toBe("check");
    expect(chatRetryPlan("busy", "reply", false)).toBe("check");
  });

  it("offers no button when retrying cannot help", () => {
    for (const kind of ["rate_limited", "conversation_full", "not_found", "unavailable"] as const) {
      expect(chatRetryPlan(kind, "send", false)).toBeNull();
    }
    expect(chatRetryPlan("unavailable", "reply", true)).toBe("regenerate");
  });
});
