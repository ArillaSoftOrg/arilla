import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { assessSerpApiPlan, createPlanGate } from "./live-plan.ts";
import { createSerpApiClient, type SerpApiAccount } from "./serpapi/client.ts";

const caps = { monthly: 200, hourly: 40 };
const KEY = "SENTETIKANAHTAR0123456789abcdef";

const account = (over: Partial<SerpApiAccount> = {}): SerpApiAccount => ({
  planName: "Free Plan",
  perMonth: 250,
  left: 240,
  usedThisMonth: 10,
  usedThisHour: 2,
  hourlyLimit: 50,
  ...over,
});

describe("assessSerpApiPlan (sentetik hesap yanıtları)", () => {
  it("ücretsiz plan ve kalan kota varken izin verir", () => {
    expect(assessSerpApiPlan(account(), caps)).toEqual({ ok: true });
  });

  it("plan adı büyük/küçük harf ve boşluktan etkilenmez ama 'Free Plan' dışı HER ŞEY engellenir", () => {
    expect(assessSerpApiPlan(account({ planName: "  free plan " }), caps).ok).toBe(true);
    for (const planName of [
      "Starter",
      "Developer",
      "Production",
      "Free Plan Plus",
      "Big Data",
      "Enterprise",
      "",
    ]) {
      expect(assessSerpApiPlan(account({ planName }), caps), planName).toEqual({
        ok: false,
        reason: "not_free_plan",
      });
    }
  });

  it("aylık hak 250'nin üstündeyse (plan yükselmiş) engeller", () => {
    expect(assessSerpApiPlan(account({ perMonth: 1000 }), caps)).toEqual({
      ok: false,
      reason: "not_free_plan",
    });
  });

  it("kalan kota bitmişse ya da sağlayıcı sayacı bizim aylık tavanımıza (200) ulaşmışsa engeller", () => {
    expect(assessSerpApiPlan(account({ left: 0 }), caps)).toEqual({
      ok: false,
      reason: "monthly_exhausted",
    });
    expect(assessSerpApiPlan(account({ left: 40, usedThisMonth: 200 }), caps)).toEqual({
      ok: false,
      reason: "monthly_exhausted",
    });
    expect(assessSerpApiPlan(account({ left: 41, usedThisMonth: 199 }), caps).ok).toBe(true);
  });

  it("saatlik: bizim tavanımız (40) ve sağlayıcının kendi saatlik sınırı", () => {
    expect(assessSerpApiPlan(account({ usedThisHour: 40 }), caps)).toEqual({
      ok: false,
      reason: "hourly_exhausted",
    });
    expect(assessSerpApiPlan(account({ usedThisHour: 39 }), caps).ok).toBe(true);
    expect(assessSerpApiPlan(account({ usedThisHour: 30, hourlyLimit: 30 }), caps)).toEqual({
      ok: false,
      reason: "hourly_exhausted",
    });
  });

  it("eksik/doğrulanamayan alan: izin verilmez (fail-closed)", () => {
    for (const over of [
      { planName: null },
      { perMonth: null },
      { left: null },
      { usedThisMonth: null },
    ] satisfies Partial<SerpApiAccount>[]) {
      expect(assessSerpApiPlan(account(over), caps), JSON.stringify(over)).toEqual({
        ok: false,
        reason: "unverifiable",
      });
    }
  });

  it("sentetik hesap fixture'ı (sağlayıcı istemcisinden okunan) izin verir", async () => {
    const body = readFileSync(
      new URL("./serpapi/__fixtures__/account-free.json", import.meta.url),
      "utf8",
    );
    const client = createSerpApiClient({
      apiKey: KEY,
      fetch: (async () => new Response(body, { status: 200 })) as unknown as typeof fetch,
    });
    expect(assessSerpApiPlan(await client.account(), caps)).toEqual({ ok: true });
  });

  it("ücretli plana geçiş için kod yolu yoktur: karar yalnız okur", () => {
    const source = readFileSync(new URL("./live-plan.ts", import.meta.url), "utf8");
    expect(source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")).not.toMatch(
      /upgrade|subscribe|subscription|checkout|billing|payment|purchase/i,
    );
  });
});

describe("createPlanGate", () => {
  const clock = () => {
    let t = 0;
    return {
      now: () => t,
      advance: (ms: number) => {
        t += ms;
      },
    };
  };

  it("sonucu TTL boyunca önbellekler; süre dolunca yeniden sorar", async () => {
    const c = clock();
    const fetchAccount = vi.fn(async () => account());
    const gate = createPlanGate({ account: fetchAccount, caps, ttlMs: 60_000, now: c.now });
    expect(await gate.check()).toEqual({ ok: true });
    expect(await gate.check()).toEqual({ ok: true });
    expect(fetchAccount).toHaveBeenCalledTimes(1);
    c.advance(59_999);
    await gate.check();
    expect(fetchAccount).toHaveBeenCalledTimes(1);
    c.advance(2);
    await gate.check();
    expect(fetchAccount).toHaveBeenCalledTimes(2);
  });

  it("50 eş zamanlı kontrol TEK hesap çağrısına birleşir", async () => {
    const fetchAccount = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return account();
    });
    const gate = createPlanGate({ account: fetchAccount, caps });
    const results = await Promise.all(Array.from({ length: 50 }, () => gate.check()));
    expect(fetchAccount).toHaveBeenCalledTimes(1);
    expect(results.every((r) => r.ok)).toBe(true);
  });

  it("engelleyen karar da önbelleklenir (plan değişikliği hemen çağrıya izin vermez)", async () => {
    const c = clock();
    let plan = "Starter";
    const fetchAccount = vi.fn(async () => account({ planName: plan }));
    const gate = createPlanGate({ account: fetchAccount, caps, ttlMs: 60_000, now: c.now });
    expect(await gate.check()).toEqual({ ok: false, reason: "not_free_plan" });
    plan = "Free Plan";
    expect(await gate.check()).toEqual({ ok: false, reason: "not_free_plan" });
    c.advance(60_001);
    expect(await gate.check()).toEqual({ ok: true });
  });

  it("hesap ucu hata verirse account_error (engelle), kısa süre tekrar denenmez, sonra düzelir", async () => {
    const c = clock();
    let fail = true;
    const fetchAccount = vi.fn(async () => {
      if (fail) throw new Error("ağ hatası");
      return account();
    });
    const gate = createPlanGate({
      account: fetchAccount,
      caps,
      ttlMs: 60_000,
      errorTtlMs: 15_000,
      now: c.now,
    });
    expect(await gate.check()).toEqual({ ok: false, reason: "account_error" });
    expect(await gate.check()).toEqual({ ok: false, reason: "account_error" });
    expect(fetchAccount).toHaveBeenCalledTimes(1);
    fail = false;
    c.advance(15_001);
    expect(await gate.check()).toEqual({ ok: true });
  });
});
