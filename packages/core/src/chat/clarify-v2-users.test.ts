import { describe, expect, it } from "vitest";
import { clarifyV2ModeFor } from "./clarify-v2-flag.ts";

describe("clarifyV2ModeFor (karar 0294)", () => {
  it("liste yoksa on bile kimseyi acmaz (karar 0299)", () => {
    expect(clarifyV2ModeFor(7, { CHAT_CLARIFY_V2: "on" })).toBe("shadow");
    expect(clarifyV2ModeFor(7, { CHAT_CLARIFY_V2: "shadow" })).toBe("shadow");
    expect(clarifyV2ModeFor(7, {})).toBe("off");
  });
  it("on + liste: yalniz listedeki kullanici on, digerleri shadow", () => {
    const env = { CHAT_CLARIFY_V2: "on", CHAT_CLARIFY_V2_USERS: "1, 42" };
    expect(clarifyV2ModeFor(42, env)).toBe("on");
    expect(clarifyV2ModeFor(2, env)).toBe("shadow");
  });
  it("bos liste kimseyi acmaz; * herkesi acar; shadow/off listeden etkilenmez", () => {
    expect(clarifyV2ModeFor(1, { CHAT_CLARIFY_V2: "on", CHAT_CLARIFY_V2_USERS: "" })).toBe(
      "shadow",
    );
    expect(clarifyV2ModeFor(1, { CHAT_CLARIFY_V2: "on", CHAT_CLARIFY_V2_USERS: "*" })).toBe("on");
    expect(clarifyV2ModeFor(1, { CHAT_CLARIFY_V2: "shadow", CHAT_CLARIFY_V2_USERS: "1" })).toBe(
      "shadow",
    );
  });
});
