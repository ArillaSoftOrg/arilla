/**
 * SerpApi kredi bütçesi (docs/decisions/0321, Faz B): TEK atomik Redis betiğinde çok pencereli ayırma.
 *
 * Her çağrı 1 kredidir ve 8 sayaca birden yazılır; HEPSİ tavan altındaysa ayrılır, biri doluysa HİÇBİR ŞEY
 * yazılmaz (eş zamanlı çağrılarda tavan aşılamaz):
 *
 *   sistem ay   (toplam)   <= monthly   | sistem ay   (işlem türü) ölçüm
 *   sistem gün  (toplam)   <= daily     | sistem gün  (işlem türü) ölçüm
 *   sistem saat (toplam)   <= hourly    | sistem saat (işlem türü) ölçüm
 *   kullanıcı saat (işlem türü) <= userHour[op]
 *   kullanıcı gün  (işlem türü) <= userDay[op]
 *
 * Arama (`search`) ve ürün detayı (`resolve`) ayrı sayılır; sistem tavanları toplam krediyedir.
 * Pencereler Europe/Istanbul takvimidir (`quota/windows.ts`). Anahtarlar sorgu, kimlik ya da IP içermez:
 * kullanıcı alanı `webSearchActorSubject` çıktısıdır (`user:<id>` ya da `ip:<HMAC özeti>`).
 *
 * Redis erişilemez ya da yanıt geçersizse `RedisUnavailableError` fırlar: çağıran SerpApi'yi ÇAĞIRMAZ
 * (fail-closed). Kesinleştirme, hiç denenmediyse (`attempts = 0`) ayrılan krediyi iade eder; sağlayıcıya
 * istek gittiyse hata dönse bile sayılır (muhafazakâr).
 */
import type Redis from "ioredis";
import { quotaPeriod } from "../quota/windows.ts";
import { getRedis, RedisUnavailableError } from "../redis/client.ts";
import type { LiveLimits, LiveOperation } from "./live-config.ts";

/** Gün/saat/ay bittikten sonra anahtarın okunabildiği pay (denetim, geç kesinleştirme). */
const KEY_TTL_GRACE_SECONDS = 6 * 60 * 60;

/** KEYS[1..n]; ARGV: miktar, n tavan (-1 = ölçüm), n ttl. Dönüş: 1 = ayrıldı, -i = i. sayaç dolu (hiçbir şey yazılmadı). */
export const LIVE_RESERVE_SCRIPT = `
local n = #KEYS
local amount = tonumber(ARGV[1])
for i = 1, n do
  local cap = tonumber(ARGV[1 + i])
  if cap >= 0 then
    local used = tonumber(redis.call('GET', KEYS[i]) or '0')
    if used + amount > cap then return -i end
  end
end
for i = 1, n do
  redis.call('INCRBY', KEYS[i], amount)
  if redis.call('TTL', KEYS[i]) < 0 then redis.call('EXPIRE', KEYS[i], tonumber(ARGV[1 + n + i])) end
end
return 1
`;

/** KEYS[1..n]; ARGV: fark (negatif = iade), n ttl. Tavan kontrolü YOK; sıfırın altına inmez. */
export const LIVE_SETTLE_SCRIPT = `
local delta = tonumber(ARGV[1])
for i = 1, #KEYS do
  local used = tonumber(redis.call('GET', KEYS[i]) or '0')
  local d = delta
  if d < 0 and used + d < 0 then d = -used end
  if d ~= 0 then
    redis.call('INCRBY', KEYS[i], d)
    if redis.call('TTL', KEYS[i]) < 0 then redis.call('EXPIRE', KEYS[i], tonumber(ARGV[1 + i])) end
  end
end
return 1
`;

export type LiveDenial = "system_month" | "system_day" | "system_hour" | "user_hour" | "user_day";

interface PlannedCounter {
  key: string;
  /** -1 = yalnız ölçüm (tavan yok). */
  cap: number;
  ttlSeconds: number;
  /** Bu sayaç dolarsa ret nedeni; ölçüm sayaçlarında `null`. */
  denial: LiveDenial | null;
}

export interface LiveReservation {
  readonly operation: LiveOperation;
  readonly keys: readonly string[];
  readonly ttls: readonly number[];
  readonly reserved: number;
}

export type LiveReserveResult =
  | { allowed: true; reservation: LiveReservation }
  | { allowed: false; denial: LiveDenial };

export type LiveBudgetClient = Pick<Redis, "eval" | "mget">;

function ttlFor(period: { end: Date }, now: Date): number {
  const remaining = Math.ceil((period.end.getTime() - now.getTime()) / 1000);
  return Math.max(1, remaining) + KEY_TTL_GRACE_SECONDS;
}

/** Sayaç planı (saf): anahtarlar, tavanlar ve ttl'ler. Sıra `RESERVE_SCRIPT` dönüş indeksidir. */
export function planLiveCounters(
  operation: LiveOperation,
  subject: string,
  limits: LiveLimits,
  now: Date,
): PlannedCounter[] {
  const month = quotaPeriod("month", now);
  const day = quotaPeriod("day", now);
  const hour = quotaPeriod("hour", now);
  const mttl = ttlFor(month, now);
  const dttl = ttlFor(day, now);
  const httl = ttlFor(hour, now);
  const sys = (kind: "m" | "d" | "h", id: string, part: string) =>
    `live-shopping:sys:${kind}:${id}:${part}`;
  const user = (kind: "h" | "d", id: string) =>
    `live-shopping:user:${subject}:${kind}:${id}:${operation}`;
  return [
    {
      key: sys("m", month.id, "total"),
      cap: limits.monthly,
      ttlSeconds: mttl,
      denial: "system_month",
    },
    { key: sys("m", month.id, operation), cap: -1, ttlSeconds: mttl, denial: null },
    { key: sys("d", day.id, "total"), cap: limits.daily, ttlSeconds: dttl, denial: "system_day" },
    { key: sys("d", day.id, operation), cap: -1, ttlSeconds: dttl, denial: null },
    {
      key: sys("h", hour.id, "total"),
      cap: limits.hourly,
      ttlSeconds: httl,
      denial: "system_hour",
    },
    { key: sys("h", hour.id, operation), cap: -1, ttlSeconds: httl, denial: null },
    {
      key: user("h", hour.id),
      cap: limits.userHour[operation],
      ttlSeconds: httl,
      denial: "user_hour",
    },
    {
      key: user("d", day.id),
      cap: limits.userDay[operation],
      ttlSeconds: dttl,
      denial: "user_day",
    },
  ];
}

function resolveClient(client: LiveBudgetClient | undefined): LiveBudgetClient {
  try {
    return client ?? getRedis();
  } catch (error) {
    throw new RedisUnavailableError("canli alisveris butcesi (yapilandirma)", { cause: error });
  }
}

/**
 * SerpApi çağrısından ÖNCE 1 kredi ayırır. Herhangi bir pencere doluysa `{ allowed: false, denial }` döner ve
 * hiçbir sayaç değişmez. Redis hatasında `RedisUnavailableError` fırlatır (çağıran çağrı yapmaz).
 */
export async function reserveLiveCredits(
  input: {
    operation: LiveOperation;
    subject: string;
    limits: LiveLimits;
    amount?: number;
    now?: Date;
  },
  client?: LiveBudgetClient,
): Promise<LiveReserveResult> {
  const amount = input.amount ?? 1;
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new Error("ayrilacak kredi pozitif tamsayi olmali");
  }
  const now = input.now ?? new Date();
  const counters = planLiveCounters(input.operation, input.subject, input.limits, now);
  const redis = resolveClient(client);
  let result: unknown;
  try {
    result = await redis.eval(
      LIVE_RESERVE_SCRIPT,
      counters.length,
      ...counters.map((c) => c.key),
      String(amount),
      ...counters.map((c) => String(Math.max(-1, Math.floor(c.cap)))),
      ...counters.map((c) => String(c.ttlSeconds)),
    );
  } catch (error) {
    throw new RedisUnavailableError("canli alisveris butcesi", { cause: error });
  }
  const value = Number(result);
  if (!Number.isInteger(value) || value === 0 || value > 1 || -value > counters.length) {
    throw new RedisUnavailableError("canli alisveris butcesi (yanit)");
  }
  if (value < 0) {
    const denial = counters[-value - 1]?.denial;
    // Ölçüm sayacı (tavansız) asla dolmaz; yine de biçimsiz yanıtta fail-closed.
    if (!denial) throw new RedisUnavailableError("canli alisveris butcesi (yanit)");
    return { allowed: false, denial };
  }
  return {
    allowed: true,
    reservation: {
      operation: input.operation,
      keys: counters.map((c) => c.key),
      ttls: counters.map((c) => c.ttlSeconds),
      reserved: amount,
    },
  };
}

/**
 * Ayırmayı gerçek deneme sayısına çeker. Hiç denenmediyse (`attempts = 0`) tamamı iade edilir; sağlayıcıya
 * istek gittiyse hata dönse bile sayılır.
 */
export async function settleLiveCredits(
  reservation: LiveReservation,
  attempts: number,
  client?: LiveBudgetClient,
): Promise<void> {
  const delta = Math.max(0, Math.floor(attempts)) - reservation.reserved;
  if (delta === 0) return;
  const redis = resolveClient(client);
  try {
    await redis.eval(
      LIVE_SETTLE_SCRIPT,
      reservation.keys.length,
      ...reservation.keys,
      String(delta),
      ...reservation.ttls.map(String),
    );
  } catch (error) {
    throw new RedisUnavailableError("canli alisveris butcesi kesinlestirme", { cause: error });
  }
}

/** Testlerde ve çağıranlarda enjekte edilebilen bütçe işlevleri. */
export interface LiveBudgetHooks {
  reserve?: typeof reserveLiveCredits;
  settle?: typeof settleLiveCredits;
}

export interface LiveWindowUsage {
  total: number;
  search: number;
  resolve: number;
}

export interface LiveUsageSnapshot {
  month: LiveWindowUsage;
  day: LiveWindowUsage;
  hour: LiveWindowUsage;
}

/** Salt okunur: sistem sayaçları (arama ve detay AYRI). Yönetim görünümü ve testler için. */
export async function readLiveUsage(
  now: Date = new Date(),
  client?: LiveBudgetClient,
): Promise<LiveUsageSnapshot> {
  const redis = resolveClient(client);
  const month = quotaPeriod("month", now).id;
  const day = quotaPeriod("day", now).id;
  const hour = quotaPeriod("hour", now).id;
  const keys = (kind: "m" | "d" | "h", id: string) =>
    (["total", "search", "resolve"] as const).map((p) => `live-shopping:sys:${kind}:${id}:${p}`);
  const all = [...keys("m", month), ...keys("d", day), ...keys("h", hour)];
  let values: (string | null)[];
  try {
    values = await redis.mget(...all);
  } catch (error) {
    throw new RedisUnavailableError("canli alisveris kullanimi", { cause: error });
  }
  const n = (i: number) => Number(values[i] ?? 0) || 0;
  const w = (o: number): LiveWindowUsage => ({ total: n(o), search: n(o + 1), resolve: n(o + 2) });
  return { month: w(0), day: w(3), hour: w(6) };
}
