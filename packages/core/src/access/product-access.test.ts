import { describe, expect, it } from "vitest";
import { hasCapability } from "../admin/capabilities.ts";
import type { UserRole } from "../auth/types.ts";
import {
  ADMIN_LOGIN_PATH,
  canAccessProduct,
  isProductOpen,
  isPublicProductPath,
  postAuthRedirect,
  shouldJoinEarlyAccess,
} from "./product-access.ts";

describe("product gate (karar 0321: lansman yapildi, kapi kalici acik)", () => {
  it.each([undefined, "", "closed", "open"])("isProductOpen ignores PRODUCT_ACCESS=%j", (value) => {
    expect(isProductOpen({ PRODUCT_ACCESS: value })).toBe(true);
  });

  it.each<UserRole>(["user", "creator", "moderator", "admin"])("%s passes", (role) => {
    expect(canAccessProduct({ role })).toBe(true);
  });

  it("anonymous visitors pass", () => {
    expect(canAccessProduct(null)).toBe(true);
    expect(canAccessProduct(undefined)).toBe(true);
  });

  it("the moderator's console capabilities are untouched", () => {
    expect(hasCapability("moderator", "admin.access")).toBe(true);
  });

  it("nobody is listed for early access any more", () => {
    for (const role of ["user", "creator", "moderator", "admin"] as const) {
      expect(shouldJoinEarlyAccess({ role })).toBe(false);
    }
  });
});

describe("redirects", () => {
  it("keeps the safe next behavior for everyone", () => {
    expect(postAuthRedirect({ role: "admin" }, "/yonetim")).toBe("/yonetim");
    expect(postAuthRedirect({ role: "admin" }, "//evil.example")).toBe("/");
    expect(postAuthRedirect({ role: "user" }, "/alarmlar")).toBe("/alarmlar");
    expect(postAuthRedirect({ role: "moderator" }, "/alarmlar")).toBe("/alarmlar");
    expect(postAuthRedirect({ role: "user" }, "/yonetim")).toBe("/");
  });
});

describe("isPublicProductPath", () => {
  it.each([
    "/urun/abc",
    "/kesfet",
    "/firsatlar",
    "/trendler",
    "/trendler/kuru-ciltlere-son",
    "/sohbet",
    "/sohbet/link",
    "/git/12",
  ])("%s is a product path", (path) => {
    expect(isPublicProductPath(path)).toBe(true);
  });

  it.each([
    "/",
    "/giris",
    "/gizlilik",
    "/erken-erisim",
    "/hesap",
    "/urunler",
    "/arama",
    "/trendlerim",
  ])("%s is not", (path) => {
    expect(isPublicProductPath(path)).toBe(false);
  });
});

describe("admin login path", () => {
  it("is the same login flow, no secret parameter", () => {
    expect(ADMIN_LOGIN_PATH).toBe("/giris?next=%2Fyonetim");
  });
});
