/**
 * Yalnız TESTLER için (hiçbir üretim dosyası içe aktarmaz): `live-budget.ts`in Lua betiklerini JS'te birebir
 * taklit eden sahte Redis istemcisi. JS tek iş parçacıklı olduğundan `eval` Redis gibi ATOMİKTİR; bu yüzden
 * sarmalayıcının (anahtar düzeni, argüman eşleme, ret nedeni, iade, hata davranışı) eş zamanlılık davranışı
 * buradan sınanır. Lua'nın kendisi gerçek Redis ile `live-budget.integration.test.ts`te sınanır.
 */
import { LIVE_RESERVE_SCRIPT, LIVE_SETTLE_SCRIPT, type LiveBudgetClient } from "./live-budget.ts";

export interface FakeLiveRedis {
  client: LiveBudgetClient;
  store: Map<string, number>;
  ttls: Map<string, number>;
  evalCalls: string[];
  /** `eval` hata fırlatsın (Redis erişilemez). */
  failing: boolean;
  /** Bir sonraki `eval` için ham yanıtı zorla (biçimsiz yanıt testi). */
  forcedReply: unknown;
}

export function fakeLiveRedis(): FakeLiveRedis {
  const store = new Map<string, number>();
  const ttls = new Map<string, number>();
  const state: FakeLiveRedis = {
    store,
    ttls,
    evalCalls: [],
    failing: false,
    forcedReply: undefined,
    client: undefined as unknown as LiveBudgetClient,
  };
  const get = (key: string): number => store.get(key) ?? 0;

  state.client = {
    async eval(script: string, numKeys: number, ...rest: string[]) {
      if (state.failing) throw new Error("ECONNREFUSED");
      state.evalCalls.push(script === LIVE_RESERVE_SCRIPT ? "reserve" : "settle");
      if (state.forcedReply !== undefined) {
        const reply = state.forcedReply;
        state.forcedReply = undefined;
        return reply;
      }
      const keys = rest.slice(0, numKeys);
      const argv = rest.slice(numKeys);
      if (script === LIVE_RESERVE_SCRIPT) {
        const amount = Number(argv[0]);
        for (let i = 0; i < keys.length; i++) {
          const cap = Number(argv[1 + i]);
          if (cap >= 0 && get(keys[i] as string) + amount > cap) return -(i + 1);
        }
        for (let i = 0; i < keys.length; i++) {
          const key = keys[i] as string;
          store.set(key, get(key) + amount);
          if (!ttls.has(key)) ttls.set(key, Number(argv[1 + keys.length + i]));
        }
        return 1;
      }
      if (script === LIVE_SETTLE_SCRIPT) {
        const delta = Number(argv[0]);
        for (let i = 0; i < keys.length; i++) {
          const key = keys[i] as string;
          let d = delta;
          if (d < 0 && get(key) + d < 0) d = -get(key);
          if (d !== 0) {
            store.set(key, get(key) + d);
            if (!ttls.has(key)) ttls.set(key, Number(argv[1 + i]));
          }
        }
        return 1;
      }
      throw new Error("bilinmeyen betik");
    },
    async mget(...keys: string[]) {
      if (state.failing) throw new Error("ECONNREFUSED");
      return keys.map((key) => (store.has(key) ? String(store.get(key)) : null));
    },
  } as unknown as LiveBudgetClient;
  return state;
}
