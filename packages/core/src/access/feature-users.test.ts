import { describe, expect, it } from "vitest";
import { isFeatureUser } from "./feature-users.ts";

describe("isFeatureUser", () => {
  it("opens only for listed accounts and fails closed", () => {
    const env = { CHAT_LINK_USERS: "1, 7" };
    expect(isFeatureUser("CHAT_LINK_USERS", 7, env)).toBe(true);
    expect(isFeatureUser("CHAT_LINK_USERS", 2, env)).toBe(false);
    expect(isFeatureUser("CHAT_LINK_USERS", null, env)).toBe(false);
    expect(isFeatureUser("CHAT_SHARE_USERS", 7, env)).toBe(false);
    expect(isFeatureUser("WEB_SEARCH_USERS", 7, { WEB_SEARCH_USERS: "" })).toBe(false);
    expect(isFeatureUser("WEB_SEARCH_USERS", 7, { WEB_SEARCH_USERS: "*" })).toBe(true);
    expect(isFeatureUser("WEB_SEARCH_USERS", null, { WEB_SEARCH_USERS: "*" })).toBe(true);
  });
});
