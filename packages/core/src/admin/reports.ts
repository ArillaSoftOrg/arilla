/**
 * Usage reports (decision 0386). A report is generated once, numbered, stored unchanged and
 * downloaded as CSV; the PDF is the browser print of the stored document. Counts only.
 *
 * A number that cannot be measured is `null` with a reason, never zero.
 */
import { createHash } from "node:crypto";
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { SEARCH_QUALITY_TIME_ZONE } from "../search/quality.ts";
import { recordAdminEvent } from "./audit.ts";
import { type AdminActor, assertCapability } from "./capabilities.ts";
import {
  measureReportRange,
  REPORT_DEFINITION_VERSION,
  REPORT_METRICS,
  type ReportMetric,
} from "./report-snapshot.ts";

export type ReportSegment = "all" | "external" | "staff" | "guest";

/** `archived`: added up from the stored daily or monthly counts. */
export type ReportStatus = "measured" | "archived" | "unmeasured";

export interface ReportRow {
  metric: string;
  label: string;
  source: string;
  /** `null`: the source cannot separate this segment or the whole metric is unmeasured. */
  values: Record<ReportSegment, number | null>;
  status: ReportStatus;
  note: string | null;
}

export interface ReportDocument {
  number: string;
  version: number;
  from: string;
  to: string;
  generatedAt: string;
  definitionVersion: number;
  /** The last day of the period had not ended when the report was generated. */
  incomplete: boolean;
  rows: ReportRow[];
}

export interface ReportSummary {
  number: string;
  version: number;
  from: string;
  to: string;
  generatedAt: Date;
  sha256: string;
}

export class ReportRangeError extends Error {
  constructor() {
    super("invalid_report_range");
    this.name = "ReportRangeError";
  }
}

const TEXT: Record<ReportMetric, { label: string; source: string; note?: string }> = {
  accounts_created: { label: "Yeni hesap", source: "Veritabanı: hesaplar" },
  sign_ups: { label: "Kayıt olayı", source: "Veritabanı: kimlik olayları" },
  sign_ins: {
    label: "Başarılı giriş",
    source: "Veritabanı: kimlik olayları",
    note: "Giriş sayısıdır, kişi sayısı değildir.",
  },
  active_accounts: {
    label: "Aktif hesap",
    source: "Veritabanı: giriş, sohbet, ürün görüntüleme, mağaza tıklaması",
  },
  text_searches: {
    label: "Metin araması",
    source: "Veritabanı: kimliksiz günlük arama özeti",
    note: "Kimliksizdir; hesaba, ekibe ya da kişiye ayrılamaz.",
  },
  text_searches_zero: {
    label: "Sonuçsuz metin araması",
    source: "Veritabanı: kimliksiz günlük arama özeti",
  },
  conversations_started: { label: "Açılan sohbet", source: "Veritabanı: sohbetler" },
  chat_messages: {
    label: "Sohbet kullanıcı mesajı",
    source: "Veritabanı: sohbet mesajları",
    note: "Her mesaj bir ürün araması değildir.",
  },
  chat_accounts: { label: "Sohbet kullanan hesap", source: "Veritabanı: sohbet mesajları" },
  chat_repeat_accounts: {
    label: "En az iki farklı günde sohbet eden hesap",
    source: "Veritabanı: sohbet mesajları",
  },
  chat_images: { label: "Sohbete eklenen görsel", source: "Veritabanı: sohbet ekleri" },
  link_searches: { label: "Link araması", source: "Veritabanı: link çözümleme istekleri" },
  product_views: {
    label: "Kayıtlı ürün görüntüleme",
    source: "Veritabanı: gezinme geçmişi",
    note: "Yalnız geçmiş izni olan görüntülemeler.",
  },
  merchant_clicks_raw: {
    label: "Mağaza çıkışı (ham)",
    source: "Veritabanı: tıklama kayıtları",
    note: "Otomatik (bot) trafik içerir; kişi ya da satın alma sayısı değildir.",
  },
  live_clicks: { label: "Canlı alışveriş çıkışı", source: "Veritabanı: dış tıklamalar" },
  model_calls: { label: "Yapay zekâ model çağrısı", source: "Veritabanı: API kullanımı" },
};

const UNMEASURED = [
  ["unique_persons", "Gerçek kişi sayısı", "Hesap sayısı kişi sayısı olarak doğrulanmıyor."],
  [
    "product_searches",
    "Tekilleştirilmiş ürün araması",
    "Metin araması ile sohbet örtüşmesi ölçülmüyor.",
  ],
  ["valid_merchant_clicks", "Geçerli mağaza yönlendirmesi", "Bot ve test ayıklaması yapılmıyor."],
  ["ga4_users", "GA4 kullanıcı", "Bu rapora bağlı değil; GA4 panelinden aynı dönem için alınmalı."],
  ["ga4_sessions", "GA4 oturum", "Bu rapora bağlı değil; GA4 panelinden aynı dönem için alınmalı."],
  [
    "ga4_pageviews",
    "GA4 sayfa görüntüleme",
    "Bu rapora bağlı değil; GA4 panelinden aynı dönem için alınmalı.",
  ],
] as const;

const DISTINCT = new Set<string>(["active_accounts", "chat_accounts", "chat_repeat_accounts"]);
const SEGMENTS = {
  all: ["all"],
  identity: ["all", "external", "staff"],
  with_guest: ["all", "external", "staff", "guest"],
} as const;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 366;

const istanbulDay = (at: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: SEARCH_QUALITY_TIME_ZONE }).format(at);
const utcMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
const shiftDay = (day: string, delta: number) =>
  new Date(utcMs(day) + delta * 86_400_000).toISOString().slice(0, 10);

function parseRange(from: unknown, to: unknown, today: string): { from: string; to: string } {
  const valid = (day: unknown): day is string =>
    typeof day === "string" &&
    DAY_PATTERN.test(day) &&
    !Number.isNaN(utcMs(day)) &&
    shiftDay(day, 0) === day;
  if (!valid(from) || !valid(to) || from > to || to > today || from < "2026-01-01") {
    throw new ReportRangeError();
  }
  if ((utcMs(to) - utcMs(from)) / 86_400_000 + 1 > MAX_DAYS) throw new ReportRangeError();
  return { from, to };
}

function emptyValues(): Record<ReportSegment, number | null> {
  return { all: null, external: null, staff: null, guest: null };
}

/** Stored counts for a period whose raw rows may be gone; `null` when they do not cover it. */
async function archived(
  db: Pick<Database, "execute">,
  metric: string,
  from: string,
  to: string,
): Promise<Map<string, number> | null> {
  const month =
    from.endsWith("-01") && shiftDay(to, 1).endsWith("-01") && from.slice(0, 7) === to.slice(0, 7);
  if (DISTINCT.has(metric) && !month) return null;
  const distinct = DISTINCT.has(metric);
  const result = await db.execute(sql`
    SELECT segment, sum(value)::bigint AS value, count(*)::int AS periods
      FROM report_metric_snapshot
     WHERE metric = ${metric} AND definition_version = ${REPORT_DEFINITION_VERSION}
       AND period_kind = ${distinct ? "month" : "day"}
       AND period_start >= ${from}::date AND period_start <= ${to}::date
     GROUP BY segment`);
  const expected = distinct ? 1 : (utcMs(to) - utcMs(from)) / 86_400_000 + 1;
  if (result.rows.length === 0 || result.rows.some((row) => Number(row.periods) !== expected)) {
    return null;
  }
  return new Map(result.rows.map((row) => [String(row.segment), Number(row.value)]));
}

async function buildRows(
  db: Pick<Database, "execute">,
  range: { from: string; to: string },
  now: Date,
): Promise<ReportRow[]> {
  const live = await measureReportRange(db, range, now);
  const rows: ReportRow[] = [];

  const accounts = await db.execute(sql`
    SELECT count(*)::int AS "all",
           count(*) FILTER (WHERE role = 'user')::int AS external,
           count(*) FILTER (WHERE role <> 'user')::int AS staff
      FROM app_user`);
  const account = accounts.rows[0] ?? {};
  rows.push({
    metric: "registered_accounts",
    label: "Kayıtlı hesap (rapor anında)",
    source: "Veritabanı: hesaplar",
    values: {
      all: Number(account.all),
      external: Number(account.external),
      staff: Number(account.staff),
      guest: null,
    },
    status: "measured",
    note: "Dönem sonunun değil, raporun üretildiği anın sayısıdır.",
  });

  for (const metric of REPORT_METRICS) {
    const text = TEXT[metric.name];
    const row: ReportRow = {
      metric: metric.name,
      label: text.label,
      source: text.source,
      values: emptyValues(),
      status: "unmeasured",
      note: text.note ?? null,
    };
    rows.push(row);
    const addNote = (note: string) => {
      row.note = row.note ? `${row.note} ${note}` : note;
    };
    if (range.to < metric.since) {
      addNote(`Ölçüm ${metric.since} tarihinde başladı.`);
      continue;
    }
    const start = range.from > metric.since ? range.from : metric.since;
    const retained =
      metric.retentionDays === null ||
      Date.parse(`${start}T00:00:00+03:00`) >= now.getTime() - metric.retentionDays * 86_400_000;
    const stored = retained ? null : await archived(db, metric.name, start, range.to);
    if (!retained && !stored) {
      addNote("Ham kayıtların saklama süresi doldu ve arşiv bu dönemi karşılamıyor.");
      continue;
    }
    for (const segment of SEGMENTS[metric.segments]) {
      row.values[segment] = stored
        ? (stored.get(segment) ?? null)
        : (live.find((v) => v.metric === metric.name && v.segment === segment)?.value ?? null);
    }
    row.status = stored ? "archived" : "measured";
    if (start !== range.from) addNote(`Ölçüm ${metric.since} tarihinden itibaren.`);
  }

  for (const [metric, label, note] of UNMEASURED) {
    rows.push({
      metric,
      label,
      source: "-",
      values: emptyValues(),
      status: "unmeasured",
      note,
    });
  }
  return rows;
}

const STATUS_TEXT: Record<ReportStatus, string> = {
  measured: "ölçüldü",
  archived: "arşivden",
  unmeasured: "ölçülemedi",
};

function toCsv(document: ReportDocument): string {
  const cell = (value: string | number | null) =>
    value === null ? "" : `"${String(value).replaceAll('"', '""')}"`;
  const header = [
    "rapor_no",
    "donem_baslangic",
    "donem_bitis",
    "olcum",
    "dis_hesap",
    "ekip_hesabi",
    "misafir",
    "tumu",
    "durum",
    "kaynak",
    "not",
  ];
  const lines = document.rows.map((row) =>
    [
      document.number,
      document.from,
      document.to,
      row.label,
      row.values.external,
      row.values.staff,
      row.values.guest,
      row.values.all,
      STATUS_TEXT[row.status],
      row.source,
      row.note,
    ]
      .map(cell)
      .join(";"),
  );
  // BOM: Excel reads Turkish characters correctly.
  return `\uFEFF${[header.join(";"), ...lines].join("\r\n")}\r\n`;
}

export async function generateReport(
  db: Database,
  actor: AdminActor,
  input: { from: unknown; to: unknown },
  options: { now?: Date } = {},
): Promise<{ number: string }> {
  assertCapability(actor, "reports.generate");
  const now = options.now ?? new Date();
  const today = istanbulDay(now);
  const range = parseRange(input.from, input.to, today);

  return db.transaction(async (tx) => {
    // Numbers and versions are handed out one report at a time.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('admin_report'))`);
    const prefix = `MC-RPR-${today.slice(0, 4)}-`;
    const counts = await tx.execute(sql`
      SELECT count(*) FILTER (WHERE number LIKE ${`${prefix}%`})::int AS year,
             count(*) FILTER (WHERE period_from = ${range.from}::date
                                AND period_to = ${range.to}::date)::int AS period
        FROM admin_report`);
    const number = `${prefix}${String(Number(counts.rows[0]?.year) + 1).padStart(3, "0")}`;
    const version = Number(counts.rows[0]?.period) + 1;
    const document: ReportDocument = {
      number,
      version,
      from: range.from,
      to: range.to,
      generatedAt: now.toISOString(),
      definitionVersion: REPORT_DEFINITION_VERSION,
      incomplete: range.to === today,
      rows: await buildRows(tx, range, now),
    };
    const csv = toCsv(document);
    const sha256 = createHash("sha256").update(csv, "utf8").digest("hex");
    await tx.execute(sql`
      INSERT INTO admin_report (number, period_from, period_to, version, definition_version,
                                generated_at, generated_by, document, csv, sha256)
      VALUES (${number}, ${range.from}::date, ${range.to}::date, ${version},
              ${REPORT_DEFINITION_VERSION}, ${now.toISOString()}::timestamptz, ${actor.userId},
              ${JSON.stringify(document)}, ${csv}, ${sha256})`);
    await recordAdminEvent(tx, {
      actor,
      action: "reports.generate",
      targetType: "admin_report",
      targetId: number,
      after: { from: range.from, to: range.to, version, sha256 },
    });
    return { number };
  });
}

export async function listReports(
  db: Pick<Database, "execute">,
  actor: AdminActor,
): Promise<ReportSummary[]> {
  assertCapability(actor, "reports.read");
  const result = await db.execute(sql`
    SELECT number, version, period_from::text AS "from", period_to::text AS "to",
           generated_at, sha256
      FROM admin_report ORDER BY id DESC LIMIT 100`);
  return result.rows.map((row) => ({
    number: String(row.number),
    version: Number(row.version),
    from: String(row.from),
    to: String(row.to),
    generatedAt: new Date(row.generated_at as string),
    sha256: String(row.sha256),
  }));
}

const NUMBER_PATTERN = /^MC-RPR-\d{4}-\d{3,6}$/;

export async function getReport(
  db: Pick<Database, "execute">,
  actor: AdminActor,
  number: string,
): Promise<{ document: ReportDocument; sha256: string } | null> {
  assertCapability(actor, "reports.read");
  if (!NUMBER_PATTERN.test(number)) return null;
  const result = await db.execute(
    sql`SELECT document, sha256 FROM admin_report WHERE number = ${number}`,
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    document: JSON.parse(String(row.document)) as ReportDocument,
    sha256: String(row.sha256),
  };
}

/** The stored bytes; every download is audited. */
export async function getReportCsv(
  db: Database,
  actor: AdminActor,
  number: string,
): Promise<{ name: string; body: string; sha256: string } | null> {
  assertCapability(actor, "reports.read");
  if (!NUMBER_PATTERN.test(number)) return null;
  return db.transaction(async (tx) => {
    const result = await tx.execute(
      sql`SELECT csv, sha256 FROM admin_report WHERE number = ${number}`,
    );
    const row = result.rows[0];
    if (!row) return null;
    const sha256 = String(row.sha256);
    await recordAdminEvent(tx, {
      actor,
      action: "reports.download",
      targetType: "admin_report",
      targetId: number,
      after: { sha256 },
    });
    return { name: `${number}.csv`, body: String(row.csv), sha256 };
  });
}
