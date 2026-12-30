import { describe, expect, it } from "vitest";
import {
  openingOf,
  type ProgressContext,
  type ProgressRedis,
  progressKey,
  progressViewOf,
  readProgress,
  runWithProgress,
  withStage,
} from "./progress.ts";
import { pickProgressView } from "./progress-stages.ts";

const ENV = { CHAT_PROGRESS: "on", CHAT_PROGRESS_USERS: "1" };
const CONVERSATION = "c1";

function fakeRedis(delayFirstHset?: Promise<void>) {
  const hashes = new Map<string, Record<string, string>>();
  let delayed = false;
  const of = (key: string) => {
    const hash = hashes.get(key) ?? {};
    hashes.set(key, hash);
    return hash;
  };
  const redis: ProgressRedis = {
    async hset(key, field, value) {
      if (delayFirstHset && !delayed) {
        delayed = true;
        await delayFirstHset;
      }
      of(key)[field] = value;
    },
    async hdel(key, field) {
      delete of(key)[field];
    },
    async hgetall(key) {
      return { ...of(key) };
    },
    async pexpire() {},
    async eval(_script, _keys, key, epoch) {
      const hash = of(String(key));
      if (Number(epoch) > Number(hash.epoch ?? 0)) hash.epoch = String(epoch);
    },
  };
  return { redis, hashes };
}

const context = (redis: ProgressRedis, over: Partial<ProgressContext> = {}): ProgressContext => ({
  userId: 1,
  conversationId: CONVERSATION,
  userMessageSeq: 1,
  epoch: null,
  searchStage: "catalog",
  redis,
  env: ENV,
  ...over,
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const view = (redis: ProgressRedis, seq = 1) =>
  readProgress({ userId: 1, conversationId: CONVERSATION, userMessageSeq: seq }, redis).then(
    (snapshot) => snapshot.stage,
  );

function gate() {
  let open = () => {};
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

describe("pickProgressView", () => {
  it("tek kod seçer; katalog ve internet birlikteyse ikisini söyler", () => {
    expect(pickProgressView([])).toBeNull();
    expect(pickProgressView(["catalog", "web"])).toBe("catalog_web");
    expect(pickProgressView(["catalog", "web", "evaluate"])).toBe("evaluate");
  });
});

describe("withStage", () => {
  it("aynı aşama paralel koşarken biri bitince diğeri kalır", async () => {
    const { redis } = fakeRedis();
    const first = gate();
    const second = gate();
    const run = runWithProgress(context(redis), () =>
      Promise.all([withStage("web", () => first.wait), withStage("web", () => second.wait)]),
    );
    await settle();
    first.open();
    await settle();
    expect(await view(redis)).toBe("web");
    second.open();
    await run;
    await settle();
    expect(await view(redis)).toBeNull();
  });

  it("eski turun bitişi yeni turun durumunu silmez", async () => {
    const { redis } = fakeRedis();
    const old = gate();
    const fresh = gate();
    const oldRun = runWithProgress(context(redis), () => withStage("catalog", () => old.wait));
    const freshRun = runWithProgress(context(redis, { userMessageSeq: 3 }), () =>
      withStage("web", () => fresh.wait),
    );
    await settle();
    old.open();
    await oldRun;
    await settle();
    expect(await view(redis, 3)).toBe("web");
    fresh.open();
    await freshRun;
  });

  it("aynı mesajın eski denemesi yeni denemeyi gölgelemez", async () => {
    const { redis } = fakeRedis();
    const old = gate();
    const fresh = gate();
    const runs = [
      runWithProgress(context(redis, { epoch: 1 }), () => withStage("link", () => old.wait)),
      runWithProgress(context(redis, { epoch: 2 }), () => withStage("interpret", () => fresh.wait)),
    ];
    await settle();
    expect(await view(redis)).toBe("interpret");
    fresh.open();
    await settle();
    expect(await view(redis)).toBeNull();
    old.open();
    await Promise.all(runs);
  });

  it("geciken başlangıç yazımı biten işin hayaletini bırakmaz", async () => {
    const late = gate();
    const { redis } = fakeRedis(late.wait);
    await runWithProgress(context(redis), () => withStage("catalog", async () => {}));
    late.open();
    await settle();
    await settle();
    expect(await view(redis)).toBeNull();
  });

  it("süresi dolan alan sayılmaz (silme kaybolursa)", () => {
    const hash = { "op:a": JSON.stringify({ s: "catalog", x: 10, e: null }) };
    expect(progressViewOf(hash, 9)).toBe("catalog");
    expect(progressViewOf(hash, 10)).toBeNull();
  });

  it("bayrak kapalıysa ya da Redis hata verirse iş aynen çalışır", async () => {
    const { redis, hashes } = fakeRedis();
    await expect(
      runWithProgress(context(redis, { env: {} }), () => withStage("web", async () => 7)),
    ).resolves.toBe(7);
    expect(hashes.has(progressKey(1, CONVERSATION, 1))).toBe(false);
    const broken = { ...redis, hset: () => Promise.reject(new Error("down")) };
    await expect(
      runWithProgress(context(broken), () => withStage("web", async () => 7)),
    ).resolves.toBe(7);
    await expect(
      runWithProgress(context(broken), () =>
        withStage("web", () => Promise.reject(new Error("iş hatası"))),
      ),
    ).rejects.toThrow("iş hatası");
  });
});

describe("openingOf", () => {
  const stored = JSON.stringify({ t: "cümle", e: 1 });
  it("eski denemenin cümlesi okunmaz", () => {
    expect(openingOf({ opening: stored })).toBe("cümle");
    expect(openingOf({ opening: stored, epoch: "2" })).toBeNull();
    expect(openingOf({ opening: "bozuk" })).toBeNull();
    expect(openingOf({})).toBeNull();
  });
});
