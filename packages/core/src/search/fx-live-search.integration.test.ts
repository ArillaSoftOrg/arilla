/**
 * Karar 0255: canli kur (`FX_LIVE_MODE=on`) aramada yalnizca son TCMB bultenden yeniyse ve
 * TCMB'den %3'ten fazla sapmiyorsa secilir; aksi halde TCMB. Bayrak kapaliyken canli kur
 * OKUNMAZ. Para birimi `ZQX` bu dosyaya ozeldir: diger testlerin USD satirlari karismaz.
 */
import type { Database } from "@arilla/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { refreshProductAggregates } from "../product/refresh-aggregates.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { search } from "./search.ts";
import type { QueryObject } from "./types.ts";

const WORD = "quvbrexlivefx";
const CURRENCY = "ZQX";

function textQuery(): QueryObject {
  return {
    intent: "browse",
    anchor: null,
    text: WORD,
    filters: {},
    style_tags: [],
    sort: "balanced",
    unparsed: WORD,
    confidence: 1,
  };
}

function isoDate(offsetDays: number): string {
  return new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

describe("canli kur aramada (karar 0255)", () => {
  const suffix = `fxlive-${Date.now()}`;
  let db: Database;
  let merchantId = 0;
  let productId = 0;
  let offerId = 0;
  const savedMode = process.env.FX_LIVE_MODE;

  beforeAll(async () => {
    db = getTestDb();
    await withOwnerClient(async (client) => {
      const merchant = await client.query(
        `INSERT INTO merchant (slug, name, domain, source_type, is_active, trust_score)
         VALUES ($1, $1, $2, 'xml_feed', TRUE, 80) RETURNING id`,
        [`yd-${suffix}`, `yd-${suffix}.example.test`],
      );
      merchantId = Number(merchant.rows[0].id);
      const product = await client.query(
        "INSERT INTO product (slug, title) VALUES ($1, $2) RETURNING id",
        [`urun-${suffix}`, `${WORD} kablosuz ${suffix}`],
      );
      productId = Number(product.rows[0].id);
      const offer = await client.query(
        `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw,
                            current_price, currency, is_active, in_stock)
         VALUES ($1, $2, $3, $4, $3, 3000, $5, TRUE, TRUE) RETURNING id`,
        [merchantId, productId, `x-${suffix}`, `https://x-${suffix}.example.test/u`, CURRENCY],
      );
      offerId = Number(offer.rows[0].id);
    });
    await refreshProductAggregates(db, { productIds: [productId] });
  });

  async function setRates(opts: {
    tcmb?: { rate: number; date: string };
    live?: { rate: number; at: string };
  }): Promise<void> {
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM fx_rate WHERE base = $1", [CURRENCY]);
      await client.query("DELETE FROM fx_rate_live WHERE base = $1", [CURRENCY]);
      if (opts.tcmb) {
        await client.query(
          `INSERT INTO fx_rate (source, base, quote, rate, rate_kind, effective_date, bulletin)
           VALUES ('tcmb', $1, 'TRY', $2, 'forex_selling', $3, $4)`,
          [CURRENCY, opts.tcmb.rate, opts.tcmb.date, suffix],
        );
      }
      if (opts.live) {
        await client.query(
          `INSERT INTO fx_rate_live (source, base, quote, rate, effective_at, market_session)
           VALUES ('exchangerate_dev', $1, 'TRY', $2, $3::timestamptz, 'open')`,
          [CURRENCY, opts.live.rate, opts.live.at],
        );
      }
    });
  }

  async function foreign() {
    const result = await search(db, textQuery());
    return result.items.find((item) => item.productId === productId);
  }

  beforeEach(() => {
    process.env.FX_LIVE_MODE = "on";
  });

  afterEach(() => {
    if (savedMode === undefined) delete process.env.FX_LIVE_MODE;
    else process.env.FX_LIVE_MODE = savedMode;
  });

  afterAll(async () => {
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM fx_rate WHERE base = $1", [CURRENCY]);
      await client.query("DELETE FROM fx_rate_live WHERE base = $1", [CURRENCY]);
      await client.query("DELETE FROM offer WHERE id = $1", [offerId]);
      await client.query("DELETE FROM product WHERE id = $1", [productId]);
      await client.query("DELETE FROM merchant WHERE id = $1", [merchantId]);
    });
  });

  const tenMinutesAgo = (): string => new Date(Date.now() - 10 * 60_000).toISOString();

  it("gecerli canli kur TCMB'yi gecer; kart kur zamani ve kaynagi tasir", async () => {
    const at = tenMinutesAgo();
    await setRates({ tcmb: { rate: 40, date: isoDate(-1) }, live: { rate: 40.8, at } });
    const item = await foreign();
    expect(item?.minPrice).toBe(122_400); // 30,00 * 40,8
    expect(item?.foreignPrice?.fxSource).toBe("exchangerate_dev");
    // Kart zamani saniye hassasiyetindedir (SQL `to_char`).
    expect(Math.floor(Date.parse(item?.foreignPrice?.fxAt ?? "") / 1000)).toBe(
      Math.floor(Date.parse(at) / 1000),
    );
    expect(item?.foreignPrice?.fxDate).toBe(at.slice(0, 10));
  });

  it("TCMB'den %3'ten fazla sapan canli kur reddedilir, TCMB kullanilir", async () => {
    await setRates({
      tcmb: { rate: 40, date: isoDate(-1) },
      live: { rate: 45, at: tenMinutesAgo() },
    });
    const item = await foreign();
    expect(item?.minPrice).toBe(120_000);
    expect(item?.foreignPrice).toEqual({
      originalMinor: 3_000,
      currency: CURRENCY,
      fxDate: isoDate(-1),
    });
  });

  it("canli kur son TCMB bultenden ESKIYSE TCMB kullanilir", async () => {
    await setRates({
      tcmb: { rate: 40, date: isoDate(0) },
      live: { rate: 40.5, at: new Date(`${isoDate(-1)}T20:00:00Z`).toISOString() },
    });
    expect((await foreign())?.minPrice).toBe(120_000);
  });

  it("TCMB yokken gecerli canli kur tek basina kullanilir", async () => {
    await setRates({ live: { rate: 41, at: tenMinutesAgo() } });
    const item = await foreign();
    expect(item?.minPrice).toBe(123_000);
    expect(item?.foreignPrice?.fxSource).toBe("exchangerate_dev");
  });

  it("gelecek tarihli ve cok eski canli kur reddedilir (kur yoksa TL fiyat yok)", async () => {
    await setRates({ live: { rate: 41, at: new Date(Date.now() + 3_600_000).toISOString() } });
    expect((await foreign())?.minPrice).toBeNull();
    await setRates({ live: { rate: 41, at: new Date(Date.now() - 5 * 86_400_000).toISOString() } });
    expect((await foreign())?.minPrice).toBeNull();
  });

  it("bayrak kapaliyken (off/shadow) canli kur OKUNMAZ", async () => {
    await setRates({
      tcmb: { rate: 40, date: isoDate(-1) },
      live: { rate: 40.8, at: tenMinutesAgo() },
    });
    for (const mode of ["off", "shadow"]) {
      process.env.FX_LIVE_MODE = mode;
      const item = await foreign();
      expect(item?.minPrice).toBe(120_000);
      expect(item?.foreignPrice?.fxSource).toBeUndefined();
    }
    delete process.env.FX_LIVE_MODE;
    expect((await foreign())?.minPrice).toBe(120_000);
  });
});
