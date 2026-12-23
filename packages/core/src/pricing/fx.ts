/**
 * Yaklasik TRY gosterimi (karar 0113).
 *
 * Kurallar:
 * - Orijinal tutar ve para birimi DEGISMEZ; donusum yalnizca gosterim icindir
 *   ve her zaman "yaklasik" olarak, kaynak (TCMB) ve kur tarihiyle sunulur.
 * - Kur yoksa ya da `MAX_RATE_AGE_DAYS`'ten eskiyse donusum YAPILMAZ (null);
 *   kur uydurulmaz, sabit kur kullanilmaz.
 * - Canli kur (karar 0255, `FX_LIVE_MODE=on`): `fx_rate_live`'daki 15 dakika gecikmeli
 *   gostergesel kur, YALNIZCA son TCMB bultenden yeniyse ve TCMB'den %3'ten fazla
 *   sapmiyorsa secilir; aksi halde TCMB (resmi yedek) kullanilir.
 * - Hesap tamsayi/BigInt ile yapilir: float yok (fiyatlar kurus/cent tamsayi).
 */
import { type Database, fxRate, fxRateLive } from "@arilla/db";
import { and, desc, eq } from "drizzle-orm";

/** TCMB hafta sonu ve resmi tatilde bulten yayimlamaz; 4 gun uzun tatili kapsar. */
export const MAX_RATE_AGE_DAYS = 4;
const RATE_SCALE = 100_000_000n;

/** Canli kurun kabul penceresi ve sapma siniri (`services/ingest/pricing/fx_live.py` ile ayni). */
export const LIVE_MAX_AGE_HOURS = 96;
export const LIVE_MAX_DEVIATION = 0.03;
const LIVE_FUTURE_SKEW_MS = 5 * 60_000;
/** TCMB bulteni yaklasik 12:30 UTC'de (15:30 TR) yayimlanir; canli kur bundan yeni olmali. */
const TCMB_BULLETIN_TIME = "T12:30:00Z";

export type FxSource = "tcmb" | "exchangerate_dev";

/** Karar 0255: `off` ve `shadow` canli kuru OKUMAZ (shadow'da yalniz ingest yazar); yalniz `on` okur. */
export function fxLiveEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.FX_LIVE_MODE?.trim().toLowerCase() === "on";
}

export interface FxQuote {
  source: FxSource;
  base: string;
  /** 1 birim base = `rate` TRY; ondalik metin (NUMERIC(20,8)). */
  rate: string;
  rateKind: "forex_selling" | "forex_buying" | "market_mid";
  /** Bulten (TCMB) ya da gozlem (canli, UTC) tarihi, YYYY-MM-DD. */
  effectiveDate: string;
  /** Yalnizca canli kur: saglayicinin gozlem zamani (ISO, UTC). */
  effectiveAt?: string | null;
  bulletin: string | null;
}

export interface ApproxTry {
  /** Yaklasik TRY, kurus. */
  approxTryMinor: number;
  /** Kaynak tutar ve para birimi (degismez). */
  originalMinor: number;
  currency: string;
  quote: FxQuote;
}

function scaledRate(rate: string): bigint | null {
  const match = /^(\d{1,12})(?:\.(\d{1,8}))?$/.exec(rate.trim());
  if (!match) return null;
  const [, whole = "0", fraction = ""] = match;
  const value = BigInt(whole) * RATE_SCALE + BigInt(fraction.padEnd(8, "0"));
  return value > 0n ? value : null;
}

function ageDays(effectiveDate: string, now: Date): number | null {
  const parsed = Date.parse(`${effectiveDate}T00:00:00Z`);
  if (Number.isNaN(parsed)) return null;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.floor((today - parsed) / 86_400_000);
}

/** Kaynak tutari yaklasik TRY'ye cevirir; kur yok/eski/gecersizse null. */
export function approximateTry(
  amountMinor: number,
  currency: string,
  quote: FxQuote | null,
  now: Date = new Date(),
): ApproxTry | null {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) return null;
  if (!quote || quote.base !== currency || currency === "TRY") return null;
  const age = ageDays(quote.effectiveDate, now);
  if (age === null || age < 0 || age > MAX_RATE_AGE_DAYS) return null;
  if (quote.effectiveAt != null) {
    const at = Date.parse(quote.effectiveAt);
    if (Number.isNaN(at)) return null;
    const delta = now.getTime() - at;
    if (delta < -LIVE_FUTURE_SKEW_MS || delta > LIVE_MAX_AGE_HOURS * 3_600_000) return null;
  }
  const rate = scaledRate(quote.rate);
  if (rate === null) return null;
  // amount(cent) * rate / 1e8 -> kurus; yarim yukari yuvarlama.
  const product = BigInt(amountMinor) * rate;
  const approx = (product + RATE_SCALE / 2n) / RATE_SCALE;
  if (approx > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return { approxTryMinor: Number(approx), originalMinor: amountMinor, currency, quote };
}

/** Hangi kurun gecerli oldugu (saf mantik; SQL'deki `fxCte` ayni kurali tasir). */
export function chooseQuote(
  tcmb: FxQuote | null,
  live: FxQuote | null,
  now: Date = new Date(),
): FxQuote | null {
  const official = tcmb && approximateTry(1, tcmb.base, tcmb, now) !== null ? tcmb : null;
  if (!live || live.effectiveAt == null || live.source !== "exchangerate_dev") return official;
  const at = Date.parse(live.effectiveAt);
  const delta = now.getTime() - at;
  if (Number.isNaN(at) || delta < -LIVE_FUTURE_SKEW_MS || delta > LIVE_MAX_AGE_HOURS * 3_600_000) {
    return official;
  }
  const rate = Number(live.rate);
  if (!Number.isFinite(rate) || rate <= 0) return official;
  if (official) {
    const bulletinAt = Date.parse(`${official.effectiveDate}${TCMB_BULLETIN_TIME}`);
    if (!(at > bulletinAt)) return official;
    const reference = Number(official.rate);
    if (Math.abs(rate - reference) / reference > LIVE_MAX_DEVIATION) return official;
  }
  return live;
}

/** En guncel kur: TCMB doviz satis; canli mod aciksa (karar 0255) gecerli canli kur onu gecer. */
export async function latestFxQuote(
  db: Database,
  base: string,
  live: boolean = fxLiveEnabled(),
  now: Date = new Date(),
): Promise<FxQuote | null> {
  const tcmb = await latestTcmbQuote(db, base);
  if (!live) return tcmb;
  return chooseQuote(tcmb, await latestLiveQuote(db, base), now);
}

async function latestLiveQuote(db: Database, base: string): Promise<FxQuote | null> {
  const rows = await db
    .select({
      base: fxRateLive.base,
      rate: fxRateLive.rate,
      effectiveAt: fxRateLive.effectiveAt,
    })
    .from(fxRateLive)
    .where(
      and(
        eq(fxRateLive.source, "exchangerate_dev"),
        eq(fxRateLive.base, base),
        eq(fxRateLive.quote, "TRY"),
      ),
    )
    .orderBy(desc(fxRateLive.effectiveAt))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    source: "exchangerate_dev",
    base: row.base,
    rate: String(row.rate),
    rateKind: "market_mid",
    effectiveDate: row.effectiveAt.toISOString().slice(0, 10),
    effectiveAt: row.effectiveAt.toISOString(),
    bulletin: null,
  };
}

/** En guncel TCMB doviz satis kuru (yoksa null). */
export async function latestTcmbQuote(db: Database, base: string): Promise<FxQuote | null> {
  const rows = await db
    .select({
      base: fxRate.base,
      rate: fxRate.rate,
      rateKind: fxRate.rateKind,
      effectiveDate: fxRate.effectiveDate,
      bulletin: fxRate.bulletin,
    })
    .from(fxRate)
    .where(
      and(
        eq(fxRate.source, "tcmb"),
        eq(fxRate.base, base),
        eq(fxRate.quote, "TRY"),
        eq(fxRate.rateKind, "forex_selling"),
      ),
    )
    .orderBy(desc(fxRate.effectiveDate))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    source: "tcmb",
    base: row.base,
    rate: String(row.rate),
    rateKind: row.rateKind,
    effectiveDate: String(row.effectiveDate),
    bulletin: row.bulletin,
  };
}
