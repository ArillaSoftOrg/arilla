/**
 * Ortak koruma akışının Redis tek-uçuş kilidi (`redisFlight`), GERÇEK yerel Redis ile. Gemini grounding'in
 * kullandığı kilit `guard.ts`e taşındı; davranışı (SET NX PX, bırakma, eş zamanlı tek kazanan) burada sınanır.
 */
import { afterAll, describe, expect, it } from "vitest";
import { getRedis } from "../redis/client.ts";
import { guardFlightKey, redisFlight, runGuarded } from "./guard.ts";

const keys: string[] = [];
const fresh = (label: string): string => {
  const key = guardFlightKey("integration-test", label, String(Date.now()), String(Math.random()));
  keys.push(`wsf:${key}`);
  return key;
};

afterAll(async () => {
  if (keys.length > 0) await getRedis().del(...keys);
  getRedis().disconnect();
});

describe("redisFlight (gerçek Redis)", () => {
  it("aynı anahtarı ikinci kez alamazsın; bırakınca yeniden alınır", async () => {
    const key = fresh("nx");
    expect(await redisFlight.acquire(key, 5_000)).toBe(true);
    expect(await redisFlight.acquire(key, 5_000)).toBe(false);
    await redisFlight.release(key);
    expect(await redisFlight.acquire(key, 5_000)).toBe(true);
    await redisFlight.release(key);
  });

  it("kilit PX süresi dolunca kendiliğinden düşer (sızıntı yok)", async () => {
    const key = fresh("px");
    expect(await redisFlight.acquire(key, 200)).toBe(true);
    expect(await getRedis().pttl(`wsf:${key}`)).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 300));
    expect(await redisFlight.acquire(key, 5_000)).toBe(true);
    await redisFlight.release(key);
  });

  it("runGuarded + gerçek kilit: 10 eş zamanlı aynı istek -> tek kazanan, 9 busy, kilit sonunda bırakılır", async () => {
    const key = fresh("race");
    let executed = 0;
    const run = () =>
      runGuarded<string>({
        flight: redisFlight,
        flightKey: key,
        flightTtlMs: 5_000,
        reserve: async () => ({ settle: async () => undefined }),
        deny: (reason) => reason,
        execute: async (ctx) => {
          executed++;
          ctx.attempts = 1;
          await new Promise((r) => setTimeout(r, 50));
          return "ok";
        },
      });
    const results = await Promise.all(Array.from({ length: 10 }, run));
    expect(results.filter((r) => r === "ok")).toHaveLength(1);
    expect(results.filter((r) => r === "busy")).toHaveLength(9);
    expect(executed).toBe(1);
    // kilit bırakıldı: yeni istek geçer
    expect(await run()).toBe("ok");
  });
});
