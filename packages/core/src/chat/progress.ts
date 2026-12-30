/**
 * Karar 0374: süren sohbet işlerinin kısa ömürlü kaydı (Redis hash; veritabanına yazılmaz, sohbet geçmişine
 * girmez). Her iş ÖRNEĞİ kendi alanını yazar ve yalnız onu siler: paralel ya da eski bir işin bitişi başka bir
 * işin durumunu silemez. Kayıt hiçbir zaman beklenmez ve hata fırlatmaz; işin sonucu ya da akışı değişmez.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { getRedis } from "../redis/client.ts";
import { type ProgressStage, type ProgressView, pickProgressView } from "./progress-stages.ts";

type Env = Readonly<Record<string, string | undefined>>;

export interface ProgressRedis {
  hset(key: string, field: string, value: string): Promise<unknown>;
  hdel(key: string, field: string): Promise<unknown>;
  hgetall(key: string): Promise<Record<string, string>>;
  pexpire(key: string, ms: number): Promise<unknown>;
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
}

export function isChatProgressEnabled(
  userId: number | null | undefined,
  env: Env = process.env,
): boolean {
  if (env.CHAT_PROGRESS !== "on") return false;
  const list = (env.CHAT_PROGRESS_USERS ?? "").split(",").map((part) => part.trim());
  return list.includes("*") || (typeof userId === "number" && list.includes(String(userId)));
}

/** Başlangıç cümlesi göstergeye ek, kendi bayrağıyla açılır (model istemi değişir). */
export function isChatOpeningEnabled(
  userId: number | null | undefined,
  env: Env = process.env,
): boolean {
  return env.CHAT_PROGRESS_OPENING === "on" && isChatProgressEnabled(userId, env);
}

/** Kayıt bu süreden uzun yaşamaz (süreç çökse de). */
const KEY_TTL_MS = 200_000;
/** Silme yazımı kaybolursa iş bu süre sonunda yok sayılır (aşamanın kendi üst sınırının üstü). */
const STAGE_MAX_MS: Readonly<Record<ProgressStage, number>> = {
  interpret: 30_000,
  image: 30_000,
  catalog: 60_000,
  similar: 60_000,
  web: 45_000,
  secondhand: 45_000,
  evaluate: 15_000,
  compare: 15_000,
  compose: 90_000,
  link: 150_000,
};

/** Tur denemesi numarası yalnız büyür; geç kalan eski deneme geri alamaz. */
const RAISE_EPOCH = `
local current = tonumber(redis.call('HGET', KEYS[1], 'epoch') or '0')
if tonumber(ARGV[1]) > current then redis.call('HSET', KEYS[1], 'epoch', ARGV[1]) end
return 1`;

export interface ProgressContext {
  userId: number;
  conversationId: string;
  /** Kullanıcı mesajının sırası; okunmadan önce `null` (kayıt yazılmaz). */
  userMessageSeq: number | null;
  /** Tur kirasının dönemi: aynı mesajın eski denemesinin işleri yok sayılır. */
  epoch: number | null;
  /** Katalog araması bu turda nasıl adlandırılır. */
  searchStage: "catalog" | "similar";
  redis?: ProgressRedis;
  env?: Env;
}

export function progressKey(
  userId: number,
  conversationId: string,
  userMessageSeq: number,
): string {
  return `chat:progress:u${userId}:${conversationId}:${userMessageSeq}`;
}

const storage = new AsyncLocalStorage<ProgressContext>();

/** `fn` içindeki `withStage` çağrıları bu tura yazar. */
export function runWithProgress<T>(context: ProgressContext, fn: () => T): T {
  return storage.run(context, fn);
}

export function progressContext(): ProgressContext | undefined {
  return storage.getStore();
}

function begin(context: ProgressContext, stage: ProgressStage): (() => void) | null {
  if (context.userMessageSeq === null) return null;
  if (!isChatProgressEnabled(context.userId, context.env)) return null;
  try {
    const redis = context.redis ?? (getRedis() as unknown as ProgressRedis);
    const key = progressKey(context.userId, context.conversationId, context.userMessageSeq);
    const field = `op:${randomUUID()}`;
    const epoch = context.epoch;
    const value = JSON.stringify({ s: stage, x: Date.now() + STAGE_MAX_MS[stage], e: epoch });
    const started = Promise.all([
      redis.hset(key, field, value),
      redis.pexpire(key, KEY_TTL_MS),
      ...(epoch === null ? [] : [redis.eval(RAISE_EPOCH, 1, key, epoch)]),
    ]).catch(() => {});
    // Bitiş, KENDİ başlangıç yazımının ardına zincirlenir: geç kalan yazım hayalet bırakamaz.
    return () => {
      void started.then(() => redis.hdel(key, field)).catch(() => {});
    };
  } catch {
    return null;
  }
}

/** Sarmalanamayan bloklar için: dönen işlev işi bitirir (`finally` içinde çağrılır). */
export function beginStage(stage: ProgressStage): () => void {
  const context = storage.getStore();
  return (context ? begin(context, stage) : null) ?? (() => {});
}

/** Gerçek işi sarar. Bağlam yoksa, bayrak kapalıysa ya da Redis yoksa `fn` aynen çalışır. */
export async function withStage<T>(stage: ProgressStage, fn: () => Promise<T>): Promise<T> {
  const end = beginStage(stage);
  try {
    return await fn();
  } finally {
    end();
  }
}

/** Sunucu kararından sonra, doğrulanmış cümle yazılır. Beklenmez, hata fırlatmaz. */
export function publishOpening(context: ProgressContext, text: string): void {
  if (context.userMessageSeq === null) return;
  if (!isChatProgressEnabled(context.userId, context.env)) return;
  try {
    const redis = context.redis ?? (getRedis() as unknown as ProgressRedis);
    const key = progressKey(context.userId, context.conversationId, context.userMessageSeq);
    void Promise.all([
      redis.hset(key, "opening", JSON.stringify({ t: text, e: context.epoch })),
      redis.pexpire(key, KEY_TTL_MS),
    ]).catch(() => {});
  } catch {
    // Kayıt yoksa yalnız gösterge görünür.
  }
}

/** Eski denemenin cümlesi okunmaz. */
export function openingOf(hash: Record<string, string>): string | null {
  try {
    const value = JSON.parse(hash.opening ?? "null") as { t?: unknown; e: number | null } | null;
    if (!value || typeof value.t !== "string") return null;
    return value.e !== null && value.e < Number(hash.epoch ?? 0) ? null : value.t;
  } catch {
    return null;
  }
}

/** Ham hash -> gösterilecek tek kod. Süresi dolan ve eski denemeye ait işler sayılmaz. */
export function progressViewOf(
  hash: Record<string, string>,
  now: number = Date.now(),
): ProgressView | null {
  const current = Number(hash.epoch ?? 0);
  const active: ProgressStage[] = [];
  for (const [field, raw] of Object.entries(hash)) {
    if (!field.startsWith("op:")) continue;
    try {
      const op = JSON.parse(raw) as { s: ProgressStage; x: number; e: number | null };
      if (op.x <= now) continue;
      if (op.e !== null && op.e < current) continue;
      active.push(op.s);
    } catch {
      // Bozuk alan yok sayılır.
    }
  }
  return pickProgressView(active);
}

export interface ProgressSnapshot {
  stage: ProgressView | null;
  opening: string | null;
}

export async function readProgress(
  input: { userId: number; conversationId: string; userMessageSeq: number },
  redis: ProgressRedis = getRedis() as unknown as ProgressRedis,
): Promise<ProgressSnapshot> {
  try {
    const hash = await redis.hgetall(
      progressKey(input.userId, input.conversationId, input.userMessageSeq),
    );
    return { stage: progressViewOf(hash), opening: openingOf(hash) };
  } catch {
    return { stage: null, opening: null };
  }
}
