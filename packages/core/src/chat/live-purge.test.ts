/** Karar 0366: sohbet silinince Redis'teki canlı arama VE otomatik dış arama kayıtları gider. */
import { describe, expect, it } from "vitest";
import { redisLiveSessionStore } from "./live-chat.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

/** `MATCH` desenini (yalnız `*` ve `[..]`) Redis gibi uygulayan sahte istemci. */
function fakeRedis(keys: Set<string>) {
  const toRegExp = (pattern: string) => new RegExp(`^${pattern.replaceAll("*", ".*")}$`);
  return {
    set: async () => "OK",
    get: async () => null,
    getdel: async () => null,
    scan: async (_c: string, _m: "MATCH", pattern: string): Promise<[string, string[]]> => [
      "0",
      [...keys].filter((key) => toRegExp(pattern).test(key)),
    ],
    del: async (...gone: string[]) => gone.filter((key) => keys.delete(key)).length,
  };
}

describe("purge", () => {
  it("yalnız bu sohbetin içerik kayıtlarını siler; kota sayaçları kalır", async () => {
    const mine = [
      `chatlive:${ID}:lr_1:p`,
      `extauto:p:${ID}:1`,
      `extauto:l:${ID}:1`,
      `extauto:k:${ID}:istek`,
    ];
    const rest = [
      `chatlive:${OTHER}:lr_1:p`,
      `extauto:p:${OTHER}:1`,
      `extauto:cnt:c:${ID}`,
      "extauto:cnt:u:1:d:2026-01-01",
    ];
    const keys = new Set([...mine, ...rest]);
    const store = redisLiveSessionStore(() => fakeRedis(keys));
    expect(await store.purge(ID)).toBe(mine.length);
    expect([...keys].sort()).toEqual([...rest].sort());
  });

  it("UUID olmayan kimlik desen olarak kullanılmaz", async () => {
    const keys = new Set([`extauto:p:${ID}:1`]);
    const store = redisLiveSessionStore(() => fakeRedis(keys));
    expect(await store.purge("*")).toBe(0);
    expect(keys.size).toBe(1);
  });
});
