import { describe, expect, it } from "vitest";
import { signupEmailChoice } from "./signup-email-cookie.ts";

describe("signupEmailChoice", () => {
  it("panel ve modal degerlerini ayirir; bilinmeyen deger secim sayilmaz", () => {
    expect(signupEmailChoice("1")).toEqual({ granted: true, fromModal: false });
    expect(signupEmailChoice("0")).toEqual({ granted: false, fromModal: false });
    expect(signupEmailChoice("m1")).toEqual({ granted: true, fromModal: true });
    expect(signupEmailChoice("m0")).toEqual({ granted: false, fromModal: true });
    expect(signupEmailChoice(undefined)).toBeNull();
    expect(signupEmailChoice("x")).toBeNull();
  });
});
