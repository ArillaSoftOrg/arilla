import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { RedisUnavailableError } from "../redis/client.ts";
import { type GuardSteps, guardFlightKey, runGuarded, webSearchActorSubject } from "./guard.ts";

type Result = { status: string };

function harness(over: Partial<GuardSteps<Result>> = {}) {
  const log: string[] = [];
  const steps: GuardSteps<Result> = {
    flight: {
      acquire: async () => {
        log.push("acquire");
        return true;
      },
      release: async () => {
        log.push("release");
      },
    },
    flightKey: "k",
    flightTtlMs: 1000,
    reserve: async () => {
      log.push("reserve");
      return {
        settle: async (attempts: number) => {
          log.push(`settle:${attempts}`);
        },
      };
    },
    allowActor: async () => {
      log.push("actor");
      return true;
    },
    deny: (reason) => {
      log.push(`deny:${reason}`);
      return { status: reason };
    },
    execute: async (ctx) => {
      log.push("execute");
      ctx.attempts = 1;
      return { status: "ok" };
    },
    afterSettle: async () => {
      log.push("after");
    },
    ...over,
  };
  return { log, steps };
}

describe("runGuarded", () => {
  it("sıra: kilit -> bütçe -> kişi limiti -> çağrı -> kesinleştirme -> kayıt -> kilit bırak", async () => {
    const { log, steps } = harness();
    expect(await runGuarded(steps)).toEqual({ status: "ok" });
    expect(log).toEqual(["acquire", "reserve", "actor", "execute", "settle:1", "after", "release"]);
  });

  it("kilit başkasındaysa: busy, bütçe ayrılmaz, çağrı yok, kilit bırakılmaz", async () => {
    const { log, steps } = harness({
      flight: { acquire: async () => false, release: async () => undefined },
    });
    expect(await runGuarded(steps)).toEqual({ status: "busy" });
    expect(log).toEqual(["deny:busy"]);
  });

  it("kilit Redis hatası verirse unavailable (çağrı yok); başka hata yukarı fırlar", async () => {
    const down = harness({
      flight: {
        acquire: async () => {
          throw new RedisUnavailableError("kilit");
        },
        release: async () => undefined,
      },
    });
    expect(await runGuarded(down.steps)).toEqual({ status: "unavailable" });
    expect(down.log).toEqual(["deny:unavailable"]);

    const boom = harness({
      flight: {
        acquire: async () => {
          throw new Error("beklenmeyen");
        },
        release: async () => undefined,
      },
    });
    await expect(runGuarded(boom.steps)).rejects.toThrow("beklenmeyen");
  });

  it("bütçe reddi: limited ya da unavailable, çağrı yok, kilit bırakılır", async () => {
    for (const reason of ["limited", "unavailable"] as const) {
      const { log, steps } = harness({ reserve: async () => reason });
      expect(await runGuarded(steps)).toEqual({ status: reason });
      expect(log).toEqual(["acquire", `deny:${reason}`, "release"]);
    }
  });

  it("kişi limiti doluysa: limited, ayrılan bütçe tamamen iade (settle 0), çağrı yok", async () => {
    const { log, steps } = harness({ allowActor: async () => false });
    expect(await runGuarded(steps)).toEqual({ status: "limited" });
    expect(log).toEqual(["acquire", "reserve", "deny:limited", "settle:0", "release"]);
  });

  it("çağrı hata verirse: gerçek deneme kesinleştirilir, kayıt YAZILMAZ, hata yukarı fırlar, kilit bırakılır", async () => {
    const { log, steps } = harness({
      execute: async (ctx) => {
        log.push("execute");
        ctx.attempts = 1;
        throw new Error("sağlayıcı");
      },
    });
    await expect(runGuarded(steps)).rejects.toThrow("sağlayıcı");
    expect(log).toEqual(["acquire", "reserve", "actor", "execute", "settle:1", "release"]);
  });

  it("deneme sayısı bilinmiyorsa (null) kesinleştirme yapılmaz (muhafazakâr)", async () => {
    const { log, steps } = harness({
      execute: async (ctx) => {
        log.push("execute");
        ctx.attempts = null;
        return { status: "ok" };
      },
    });
    await runGuarded(steps);
    expect(log).not.toContain("settle:0");
    expect(log.some((entry) => entry.startsWith("settle"))).toBe(false);
  });

  it("kesinleştirme hatası sonucu bozmaz; bildirilir", async () => {
    const seen: unknown[] = [];
    const { log, steps } = harness({
      reserve: async () => ({
        settle: async () => {
          throw new RedisUnavailableError("kesinleştirme");
        },
      }),
      onSettleError: (error) => void seen.push(error),
    });
    expect(await runGuarded(steps)).toEqual({ status: "ok" });
    expect(seen).toHaveLength(1);
    expect(log).toContain("after");
    expect(log.at(-1)).toBe("release");
  });

  it("beklenmeyen bütçe hatası yukarı fırlar ama kilit yine bırakılır", async () => {
    const { log, steps } = harness({
      reserve: async () => {
        throw new Error("bütçe bug");
      },
    });
    await expect(runGuarded(steps)).rejects.toThrow("bütçe bug");
    expect(log).toEqual(["acquire", "release"]);
  });
});

describe("yardımcılar", () => {
  it("guardFlightKey içeriksiz, sabit uzunlukta ve parçalara duyarlıdır", () => {
    const a = guardFlightKey("user:1", "live:search", "kulaklık");
    expect(a).toMatch(/^[0-9a-f]{40}$/);
    expect(a).not.toContain("kulakl");
    expect(a).toBe(guardFlightKey("user:1", "live:search", "kulaklık"));
    expect(a).not.toBe(guardFlightKey("user:1", "live:resolve", "kulaklık"));
    expect(a).not.toBe(guardFlightKey("user:2", "live:search", "kulaklık"));
  });

  it("Gemini akışının eski kilit anahtarıyla AYNI: sha256(subject\nquery)[0:40] (davranış değişmedi)", () => {
    const legacy = createHash("sha256")
      .update("user:7\nsony wh-1000xm5")
      .digest("hex")
      .slice(0, 40);
    expect(guardFlightKey("user:7", "sony wh-1000xm5")).toBe(legacy);
  });

  it("webSearchActorSubject: kullanıcı ya da IP özeti, ham IP girmez", () => {
    expect(webSearchActorSubject({ userId: 7, ip: "1.2.3.4" })).toBe("user:7");
    const anon = webSearchActorSubject({ userId: null, ip: "1.2.3.4" });
    expect(anon).toMatch(/^ip:/);
    expect(anon).not.toContain("1.2.3.4");
    expect(webSearchActorSubject({ userId: null, ip: null })).toBe("ip:unknown");
  });
});
