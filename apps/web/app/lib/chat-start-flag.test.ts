import { describe, expect, it } from "vitest";
import { isUnstartedGuestChat, takeChatStart, withChatStart } from "./chat-start-flag.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const ORIGIN = "https://manicepte.test";

describe("chat start flag", () => {
  it.each(["home_composer", "home_image", "guest_handoff"] as const)("round trips %s", (kind) => {
    const taken = takeChatStart(`${ORIGIN}${withChatStart(`/?s=${ID}`, kind)}`);
    expect(taken).toEqual({ cleaned: `/?s=${ID}`, kind });
  });

  it("is consumed once: the cleaned address no longer counts", () => {
    const first = takeChatStart(`${ORIGIN}/?s=${ID}&yeni=m`);
    expect(takeChatStart(`${ORIGIN}${first?.cleaned}`)).toBeNull();
  });

  it("removes an unknown value without counting it", () => {
    expect(takeChatStart(`${ORIGIN}/?s=${ID}&yeni=toString`)).toEqual({
      cleaned: `/?s=${ID}`,
      kind: null,
    });
  });
});

describe("isUnstartedGuestChat", () => {
  const user = { role: "user" };
  const canned = { role: "assistant", guestSearch: { query: "mont", steps: [] } };

  it("is true only for a guest handoff before the first follow-up", () => {
    expect(isUnstartedGuestChat([user, canned])).toBe(true);
    expect(isUnstartedGuestChat([user, canned, user])).toBe(false);
    expect(isUnstartedGuestChat([user, { role: "assistant" }])).toBe(false);
  });
});
