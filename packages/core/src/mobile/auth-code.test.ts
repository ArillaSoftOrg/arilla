import { describe, expect, it } from "vitest";
import {
  isMobileChallenge,
  issueMobileAuthCode,
  type MobileAuthCodeStore,
  mobileChallengeOf,
  redeemMobileAuthCode,
} from "./auth-code.ts";
import { isMobileApiEnabled } from "./config.ts";

function memoryStore(): MobileAuthCodeStore {
  const values = new Map<string, string>();
  return {
    async put(key, value) {
      values.set(key, value);
    },
    async take(key) {
      const value = values.get(key) ?? null;
      values.delete(key);
      return value;
    },
  };
}

const verifier = "v".repeat(43);
const challenge = mobileChallengeOf(verifier);
process.env.SESSION_SECRET ??= "birim-testi-yalnizca-yerel";

describe("mobil giriş kodu", () => {
  it("challenge biçimi", () => {
    expect(isMobileChallenge(challenge)).toBe(true);
    expect(isMobileChallenge("kisa")).toBe(false);
  });

  it("doğru verifier ile bir kez çözülür", async () => {
    const store = memoryStore();
    const code = await issueMobileAuthCode(
      { userId: 7, sessionId: "s-1", challenge, provider: "google" },
      store,
    );
    expect(await redeemMobileAuthCode({ code, verifier }, store)).toEqual({
      userId: 7,
      sessionId: "s-1",
      provider: "google",
    });
    expect(await redeemMobileAuthCode({ code, verifier }, store)).toBeNull();
  });

  it("yanlış verifier oturum açmaz ve kodu tüketir", async () => {
    const store = memoryStore();
    const code = await issueMobileAuthCode(
      { userId: 7, sessionId: "s-1", challenge, provider: "apple" },
      store,
    );
    expect(await redeemMobileAuthCode({ code, verifier: "x".repeat(43) }, store)).toBeNull();
    expect(await redeemMobileAuthCode({ code, verifier }, store)).toBeNull();
  });

  it("bayrak varsayılan kapalı", () => {
    expect(isMobileApiEnabled({})).toBe(false);
    expect(isMobileApiEnabled({ MOBILE_API_ENABLED: "true" })).toBe(true);
  });
});
