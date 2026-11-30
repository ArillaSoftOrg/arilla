import type { Database } from "@arilla/db";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import {
  autoCollectFlagEnabled,
  type CollectionFreshness,
  collectionFreshnessFindings,
  MAX_SCHEDULED_URLS,
  pickNextDue,
  readCollectionFreshness,
  type ScheduleInput,
  scheduleVerdict,
  templateFromRun,
  trendyolTemplateFromUnits,
} from "./schedule.ts";

const NOW = new Date("2026-11-26T10:00:00Z");
const DAY = 86_400_000;
const TEMPLATE = { runId: 3, queries: ["kulaklik"], maxPages: 3, urls: [] };

type Quota = ScheduleInput["status"]["quota"];
const quota = (over: Partial<Quota> = {}): Quota =>
  ({ canStart: true, blockedBy: null, nextAllowedAt: null, ...over }) as Quota;

function input(over: Partial<ScheduleInput> = {}): ScheduleInput {
  return {
    flagEnabled: true,
    status: { quota: quota(), openRun: null },
    template: TEMPLATE,
    now: NOW,
    ...over,
  };
}

describe("scheduleVerdict (karar 0220/0221): kota KAYNAK POLITIKASINDAN", () => {
  it("bayrak, politika kotasi ve sablon tamamsa kosu acilabilir", () => {
    expect(scheduleVerdict(input())).toMatchObject({ due: true, blockedBy: null });
  });

  it("bayrak kapaliyken hicbir kosu acmaz", () => {
    expect(scheduleVerdict(input({ flagEnabled: false })).blockedBy).toBe("flag_off");
  });

  it("kodda gomulu 7 gun / ayda 4 YOK: politika izin veriyorsa ayni gun yeni kosu acilir", () => {
    // Politika: aralik 0, ayda 400, haftada 100 (kullanici beyani 26 Kasim 2026).
    expect(scheduleVerdict(input({ status: { quota: quota(), openRun: null } })).due).toBe(true);
  });

  it.each([
    ["interval", "interval"],
    ["week", "week"],
    ["month", "month"],
    ["daily_requests", "quota"],
    ["disabled", "quota"],
  ] as const)("politika engeli %s -> %s", (blocked, expected) => {
    const v = scheduleVerdict(
      input({
        status: { quota: quota({ canStart: false, blockedBy: blocked }), openRun: null },
      }),
    );
    expect(v).toMatchObject({ due: false, blockedBy: expected });
  });

  it("aralik/hafta engelinde en erken an politikadan; ay doluysa sonraki ay basi", () => {
    const at = new Date(NOW.getTime() + 2 * DAY);
    const week = scheduleVerdict(
      input({
        status: {
          quota: quota({ canStart: false, blockedBy: "week", nextAllowedAt: at }),
          openRun: null,
        },
      }),
    );
    expect(week.nextAllowedAt?.toISOString()).toBe(at.toISOString());
    const month = scheduleVerdict(
      input({ status: { quota: quota({ canStart: false, blockedBy: "month" }), openRun: null } }),
    );
    expect(month.nextAllowedAt?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });

  it("acik kosu varsa yeni kosu acmaz (otomatik surdurme yok); sablon yoksa acmaz", () => {
    const v = scheduleVerdict(input({ status: { quota: quota(), openRun: {} as never } }));
    expect(v.blockedBy).toBe("open_run");
    expect(scheduleVerdict(input({ template: null })).blockedBy).toBe("no_template");
  });
});

describe("templateFromRun (Hepsiburada)", () => {
  const run = (over: Record<string, unknown> = {}) => ({
    id: 9,
    status: "completed",
    checkpoint: { queries: [" kulaklik ", "kulaklik", "", "telefon"], done: {} },
    options: { maxPages: 99 },
    ...over,
  });

  it("kapanmis arama kosusunun sorgularini tekillestirir, sayfa tavanini 50'ye kirpar", () => {
    expect(templateFromRun(run())).toEqual({
      runId: 9,
      queries: ["kulaklik", "telefon"],
      maxPages: 50,
      urls: [],
    });
  });

  it("acik, birakilmis, kesif ya da sorgusuz kosudan sablon cikmaz", () => {
    expect(templateFromRun(run({ status: "open" }))).toBeNull();
    expect(templateFromRun(run({ status: "released" }))).toBeNull();
    expect(templateFromRun(run({ checkpoint: { mode: "discovery", queries: ["x"] } }))).toBeNull();
    expect(templateFromRun(run({ checkpoint: { queries: [] } }))).toBeNull();
    expect(templateFromRun(run({ checkpoint: null }))).toBeNull();
  });
});

describe("trendyolTemplateFromUnits (karar 0221)", () => {
  const product = "https://www.trendyol.com/apple/iphone-16-pro-128gb-col-titanyum-p-857296094";

  it("urun sayfasi kayitli kanonik adresle, liste yolu kokenle; /sr ve kayitsiz urun atlanir", () => {
    expect(
      trendyolTemplateFromUnits(7, [
        { kind: "product_page", unitKey: "857296094", url: product },
        { kind: "product_page", unitKey: "857296094", url: product },
        { kind: "product_page", unitKey: "111", url: null },
        { kind: "listing_page", unitKey: "/apple-cep-telefonu-x-b101470-c103498", url: null },
        { kind: "listing_page", unitKey: "/sr", url: null },
        { kind: "product_page", unitKey: "9", url: "https://www.trendyol.com/sepet" },
      ]),
    ).toEqual({
      runId: 7,
      queries: [],
      maxPages: 1,
      urls: [product, "https://www.trendyol.com/apple-cep-telefonu-x-b101470-c103498"],
    });
  });

  it("adres yoksa sablon yok; ust sinir kosu butcesi", () => {
    expect(trendyolTemplateFromUnits(7, [])).toBeNull();
    const many = Array.from({ length: 600 }, (_, i) => ({
      kind: "product_page",
      unitKey: String(i + 1),
      url: `https://www.trendyol.com/m/u-p-${i + 1}`,
    }));
    expect(trendyolTemplateFromUnits(7, many)?.urls).toHaveLength(MAX_SCHEDULED_URLS);
  });
});

describe("autoCollectFlagEnabled", () => {
  it("yalniz acik 'true' ile acilir; varsayilan kapali", () => {
    expect(autoCollectFlagEnabled({})).toBe(false);
    expect(autoCollectFlagEnabled({ CATALOG_AUTO_COLLECT_ENABLED: "1" })).toBe(false);
    expect(autoCollectFlagEnabled({ CATALOG_AUTO_COLLECT_ENABLED: " TRUE " })).toBe(true);
  });
});

describe("collectionFreshnessFindings", () => {
  const base: CollectionFreshness = {
    source: "hepsiburada",
    enabled: true,
    lastClosedAt: new Date(NOW.getTime() - 3 * DAY),
    lastStatus: "completed",
    lastReason: null,
    newestOfferSeenAt: new Date(NOW.getTime() - 3 * DAY),
    activeOffers: 2017,
  };

  it("teklif yoksa bulgu yok", () => {
    expect(collectionFreshnessFindings({ ...base, activeOffers: 0 }, NOW)).toEqual([]);
  });

  it("sinir icinde saglikli; son kosu yarida kaldiysa bilgi", () => {
    expect(collectionFreshnessFindings(base, NOW)[0]?.severity).toBe("healthy");
    expect(collectionFreshnessFindings({ ...base, lastStatus: "aborted" }, NOW)[0]?.severity).toBe(
      "info",
    );
  });

  it("8 gunu asan teklif uyarisi (uretimdeki 16 Ekim durumu)", () => {
    const [f] = collectionFreshnessFindings(
      { ...base, newestOfferSeenAt: new Date("2026-10-16T12:00:00Z") },
      NOW,
    );
    expect(f?.severity).toBe("warning");
    expect(f?.key).toBe("collection.hepsiburada.freshness");
    expect(f?.evidence).toContain("40 gün önce");
    expect(f?.href).toBe("/yonetim/katalog/toplama");
  });

  it("Trendyol ayni 8 gun sinirini kendi anahtari ve sayfasiyla alir", () => {
    const ok = collectionFreshnessFindings(
      { ...base, source: "trendyol", newestOfferSeenAt: new Date(NOW.getTime() - 7 * DAY) },
      NOW,
    );
    expect(ok[0]).toMatchObject({ key: "collection.trendyol.freshness", severity: "healthy" });
    const [stale] = collectionFreshnessFindings(
      { ...base, source: "trendyol", newestOfferSeenAt: new Date(NOW.getTime() - 9 * DAY) },
      NOW,
    );
    expect(stale).toMatchObject({
      severity: "warning",
      href: "/yonetim/katalog/toplama/trendyol",
    });
  });
});

/**
 * Regresyon (yonetim paneli 503): tazelik sorgusu `merchant JOIN offer ... slug = $1` biciminde
 * ~14,8 milyon satirlik `offer` tablosunu dakikalarca tariyordu. Magaza kimligi ayri sorguda
 * cozulup teklif sorgusuna DEGER olarak verilmeli ve her sey `statement_timeout` altinda olmali.
 */
describe("readCollectionFreshness - sorgu bicimi", () => {
  const dialect = new PgDialect();

  function fakeDb(merchantRows: Array<{ id: number }>) {
    const executed: Array<{ sql: string; params: unknown[] }> = [];
    const tx = {
      execute: async (query: Parameters<PgDialect["sqlToQuery"]>[0]) => {
        const rendered = dialect.sqlToQuery(query);
        executed.push({ sql: rendered.sql.replace(/\s+/g, " "), params: rendered.params });
        if (/FROM merchant WHERE slug/.test(rendered.sql)) return { rows: merchantRows };
        if (/FROM offer/.test(rendered.sql)) {
          return { rows: [{ newest: "2026-11-23T10:00:00Z", active: "2017" }] };
        }
        return { rows: [{ enabled: true, closed_at: null, status: null, reason: null }] };
      },
    };
    const db = { transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) };
    return { db: db as unknown as Database, executed };
  }

  it("magaza kimligini ayri cozer, teklif sorgusuna parametre verir, join kullanmaz", async () => {
    const { db, executed } = fakeDb([{ id: 28 }]);
    const out = await readCollectionFreshness(db, "hepsiburada");
    const offer = executed.find((q) => /FROM offer/.test(q.sql));
    expect(offer?.params).toEqual([28]);
    expect(executed.some((q) => /JOIN merchant|JOIN offer/i.test(q.sql))).toBe(false);
    expect(executed.some((q) => /statement_timeout/.test(q.sql))).toBe(true);
    expect(executed.some((q) => /READ ONLY/.test(q.sql))).toBe(true);
    expect(out.activeOffers).toBe(2017);
    expect(out.newestOfferSeenAt).toEqual(new Date("2026-11-23T10:00:00Z"));
    expect(out.enabled).toBe(true);
  });

  it("magaza kaydi yoksa teklif tablosuna hic dokunmaz", async () => {
    const { db, executed } = fakeDb([]);
    const out = await readCollectionFreshness(db, "trendyol");
    expect(executed.some((q) => /FROM offer/.test(q.sql))).toBe(false);
    expect(out.activeOffers).toBe(0);
    expect(out.newestOfferSeenAt).toBeNull();
  });
});

describe("pickNextDue (karar 0230)", () => {
  const t = (iso: string) => new Date(iso);
  const hb = { source: "hepsiburada", method: "browser_fetch" as const };
  const ty = { source: "trendyol", method: "browser_extension" as const };

  it("picks the due browser source that ran least recently, never-run first", () => {
    expect(
      pickNextDue([
        { ...hb, due: true, blockedBy: null, lastRunAt: t("2026-11-29T00:00:00Z") },
        { ...ty, due: true, blockedBy: null, lastRunAt: t("2026-11-28T00:00:00Z") },
      ]),
    ).toBe("trendyol");
    expect(
      pickNextDue([
        { ...hb, due: true, blockedBy: null, lastRunAt: t("2026-11-29T00:00:00Z") },
        { ...ty, due: true, blockedBy: null, lastRunAt: null },
      ]),
    ).toBe("trendyol");
    expect(
      pickNextDue([
        { ...hb, due: true, blockedBy: null, lastRunAt: null },
        { ...ty, due: true, blockedBy: null, lastRunAt: null },
      ]),
    ).toBe("hepsiburada");
  });

  it("only picks eligible sources when given; open-run lock still sees all", () => {
    const both = [
      { ...hb, due: true, blockedBy: null, lastRunAt: t("2026-11-29T00:00:00Z") },
      { ...ty, due: true, blockedBy: null, lastRunAt: null },
    ];
    expect(pickNextDue(both, ["hepsiburada"])).toBe("hepsiburada");
    expect(pickNextDue(both, [])).toBeNull();
    expect(
      pickNextDue(
        [
          { ...hb, due: true, blockedBy: null, lastRunAt: null },
          { ...ty, due: false, blockedBy: "open_run", lastRunAt: null },
        ],
        ["hepsiburada"],
      ),
    ).toBeNull();
  });

  it("skips not-due and server sources; any open browser run blocks all", () => {
    expect(
      pickNextDue([
        { ...hb, due: false, blockedBy: "week", lastRunAt: null },
        { source: "n11", method: "server_api", due: true, blockedBy: null, lastRunAt: null },
      ]),
    ).toBeNull();
    expect(
      pickNextDue([
        { ...hb, due: true, blockedBy: null, lastRunAt: null },
        { ...ty, due: false, blockedBy: "open_run", lastRunAt: null },
      ]),
    ).toBeNull();
  });
});
