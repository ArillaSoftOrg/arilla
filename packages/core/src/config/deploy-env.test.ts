import { describe, expect, it } from "vitest";
import { isHttpsProductionDeploy, isProductionDeploy } from "./deploy-env.ts";

describe("isProductionDeploy()", () => {
  it("DEPLOY_ENV=production uretimdir", () => {
    expect(isProductionDeploy({ DEPLOY_ENV: "production" })).toBe(true);
    expect(isProductionDeploy({ DEPLOY_ENV: " production " })).toBe(true);
  });

  it("artik taninmayan VERCEL_ENV=production uretim sayilmaz (karar 0281)", () => {
    expect(isProductionDeploy({ VERCEL_ENV: "production" })).toBe(false);
  });

  it("bos, staging, development ve preview uretim degildir", () => {
    expect(isProductionDeploy({})).toBe(false);
    for (const value of ["", "staging", "development", "preview", "Production-ish"]) {
      expect(isProductionDeploy({ DEPLOY_ENV: value })).toBe(false);
    }
  });
});

describe("isHttpsProductionDeploy()", () => {
  it("VPS'te DEPLOY_ENV=production ile true", () => {
    expect(isHttpsProductionDeploy({ NODE_ENV: "production", DEPLOY_ENV: "production" })).toBe(
      true,
    );
  });

  it("yerel `next start` (http) true olmaz", () => {
    expect(isHttpsProductionDeploy({ NODE_ENV: "production" })).toBe(false);
    expect(isHttpsProductionDeploy({ NODE_ENV: "production", DEPLOY_ENV: "staging" })).toBe(false);
  });

  it("NODE_ENV=production olmadan hicbir zaman true degil", () => {
    expect(isHttpsProductionDeploy({ DEPLOY_ENV: "production" })).toBe(false);
  });
});
