import { describe, expect, it } from "vitest";
import { isQuerySenseEnabled } from "./interpreter.ts";

describe("CHAT_QUERY_SENSE flag (karar 0300)", () => {
  it("is off unless set to on", () => {
    expect(isQuerySenseEnabled({})).toBe(false);
    expect(isQuerySenseEnabled({ CHAT_QUERY_SENSE: "shadow" })).toBe(false);
    expect(isQuerySenseEnabled({ CHAT_QUERY_SENSE: " ON " })).toBe(true);
  });
});
