import { describe, expect, it } from "vitest";
import { chatUnavailableHref, parseChatUnavailable } from "./chat-unavailable.ts";

describe("chat unavailable notice (karar 0299)", () => {
  it("round-trips the message and reason through the address", () => {
    const url = new URL(chatUnavailableHref("laptop çantası & kılıf", "quota_day"), "http://x");
    expect(parseChatUnavailable(Object.fromEntries(url.searchParams))).toEqual({
      reason: "quota_day",
      draft: "laptop çantası & kılıf",
    });
  });

  it("ignores unknown reasons, prototype keys and empty drafts", () => {
    expect(parseChatUnavailable({ draft: "x", sohbet: "nope" })).toBeNull();
    expect(parseChatUnavailable({ draft: "x", sohbet: "toString" })).toBeNull();
    expect(parseChatUnavailable({ draft: "  ", sohbet: "error" })).toBeNull();
    expect(parseChatUnavailable({})).toBeNull();
  });
});
