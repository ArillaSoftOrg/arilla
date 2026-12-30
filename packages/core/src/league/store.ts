/**
 * Lig hareketleri ve hafta kapanisi (docs/decisions/0381).
 *
 * Guvenilir kaynak: yalniz sunucunun kendi kayitlari (sonuc snapshot'i, arastirma kosusu, baglanti
 * sonucu, favori, fiyat alarmi). Istemci puan, zaman ya da "tamamlandi" bilgisi gonderemez.
 *
 * Es zamanlilik: kullanici basina danisma kilidi; ayrica gunluk hak ve tekil kaynak veritabani
 * indeksleriyle zorlanir. Kacan hareketler `syncLeague` icinde kaynak tablolardan telafi edilir
 * (yalniz son 14 gun; tum sohbet gecmisi taranmaz).
 *
 * Kancalar (`noteLeague*`) ASLA firlatmaz: puan hatasi asil kullanici islemini bozmaz.
 */
import { type Database, type LeagueEventKind, type LeagueSlot, leagueMember } from "@arilla/db";
import { sql } from "drizzle-orm";
import { isInviteMpEnabled, isLeagueEnabled, leagueExemptWeeks } from "./config.ts";
import { syncMp } from "./mp-store.ts";
import { evaluateWeek, rulesForWeek, tierOf } from "./rules.ts";
import {
  isSameResearch,
  researchSignature,
  type SignatureIntent,
  signatureKey,
} from "./signature.ts";
import { addDays, istanbulDay, startOfDay, weekStartOf } from "./week.ts";

type Env = Readonly<Record<string, string | undefined>>;

/** Sonuc, mesajdan bu kadar sonra ilk kez hesaplandiysa "gecmisi acma"dir; puan vermez. */
const RESEARCH_MAX_DELAY = "15 minutes";
const RECONCILE_DAYS = 14;
/** Okuma yolunda uzlastirma en fazla bu siklikta kosar; kancalar aninda yazar. */
const RECONCILE_EVERY_MS = 5 * 60_000;
/** Son uzlastirmadan bu kadar geriye bakilir (sonuc mesajdan en cok 15 dk sonra hesaplanir). */
const RECONCILE_OVERLAP_MS = 60 * 60_000;
const MAX_PRODUCTS_PER_EVENT = 48;
const COMPARE_KEY = "'compare:' || c.day::text || ':' || array_to_string(c.product_ids, ':')";

export interface LeagueMemberRow {
  userId: number;
  joinedAt: Date;
  league: number;
  bestLeague: number;
  seenWeek: string | null;
  reconciledAt: Date | null;
  settledKey: string | null;
}

export type LeagueSource =
  | {
      kind: "research";
      userId: number;
      sourceKey: string;
      occurredAt: Date;
      productIds: readonly number[];
      /** Arama niyeti (metin/foto) ya da hazir tekillestirme anahtari (baglanti). */
      intent: SignatureIntent | { exact: string };
      flavor?: "text" | "image" | "link";
    }
  | {
      kind: Exclude<LeagueEventKind, "research">;
      userId: number;
      sourceKey: string;
      occurredAt: Date;
      productIds: readonly number[];
    };

export type RecordOutcome =
  | "awarded"
  | "recorded"
  | "repeat"
  | "duplicate"
  | "not_verified"
  | "before_join";

async function lockUser(tx: Database, userId: number): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`league:${userId}`}, 0))`);
}

async function readMember(db: Database, userId: number): Promise<LeagueMemberRow | null> {
  const result = await db.execute<{
    joined_at: Date | string;
    league: number;
    best_league: number;
    seen_week: string | null;
    reconciled_at: Date | string | null;
    settled_key: string | null;
  }>(sql`
    SELECT joined_at, league, best_league, seen_week::text AS seen_week, reconciled_at, settled_key
      FROM league_member WHERE user_id = ${userId}`);
  const row = result.rows[0];
  if (!row) return null;
  return {
    userId,
    joinedAt: new Date(row.joined_at),
    league: Number(row.league),
    bestLeague: Number(row.best_league),
    seenWeek: row.seen_week,
    reconciledAt: row.reconciled_at ? new Date(row.reconciled_at) : null,
    settledKey: row.settled_key,
  };
}

async function ensureMember(tx: Database, userId: number, now: Date): Promise<LeagueMemberRow> {
  const found = await readMember(tx, userId);
  if (found) return found;
  await tx
    .insert(leagueMember)
    .values({ userId, joinedAt: now, updatedAt: now })
    .onConflictDoNothing();
  await tx.execute(sql`
    INSERT INTO league_badge (user_id, league, reached_at)
    VALUES (${userId}, 0, ${now.toISOString()}::timestamptz)
    ON CONFLICT DO NOTHING`);
  const created = await readMember(tx, userId);
  if (!created) throw new Error("league member missing");
  return created;
}

const idArray = (ids: readonly number[]) =>
  sql`ARRAY[${sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  )}]::bigint[]`;

/** Kilit altinda cagrilir. */
async function writeEvent(
  tx: Database,
  member: LeagueMemberRow,
  source: LeagueSource,
): Promise<RecordOutcome> {
  if (source.occurredAt < member.joinedAt) return "before_join";
  const userId = member.userId;
  const day = istanbulDay(source.occurredAt);
  const weekStart = weekStartOf(day);
  const rules = rulesForWeek(weekStart);
  const productIds = [...new Set(source.productIds)]
    .filter((id) => Number.isSafeInteger(id) && id > 0)
    .slice(0, MAX_PRODUCTS_PER_EVENT);
  if (productIds.length === 0) return "not_verified";

  const known = await tx.execute(sql`
    SELECT 1 FROM league_event WHERE user_id = ${userId} AND source_key = ${source.sourceKey}`);
  if (known.rows.length > 0) return "duplicate";

  const today = await tx.execute<{ dedupe_key: string; slot: LeagueSlot | null }>(sql`
    SELECT dedupe_key, slot FROM league_event
     WHERE user_id = ${userId} AND day = ${day}::date AND (slot IS NOT NULL
           OR (kind = 'research' AND counted))`);
  const taken = new Set(today.rows.map((row) => row.slot));

  let dedupeKey: string;
  let counted = true;
  let slot: LeagueSlot | null = null;
  let lp = 0;

  if (source.kind === "research") {
    if ("exact" in source.intent) {
      dedupeKey = source.intent.exact;
      counted = !today.rows.some((row) => row.dedupe_key === dedupeKey);
    } else {
      const signature = researchSignature(source.intent);
      dedupeKey = signatureKey(signature);
      counted = !today.rows.some((row) => isSameResearch(row.dedupe_key, signature));
    }
    if (counted && !taken.has("research_1")) {
      slot = "research_1";
      lp = rules.lp.research1;
    } else if (counted && !taken.has("research_2")) {
      slot = "research_2";
      lp = rules.lp.research2;
    }
  } else {
    // Urun islemi yalniz AYNI GUNUN dogrulanmis arastirma sonucundaki urunler icin sayilir.
    const verified = await tx.execute<{ product_id: string }>(sql`
      SELECT DISTINCT p AS product_id FROM league_event e, unnest(e.product_ids) AS p
       WHERE e.user_id = ${userId} AND e.kind = 'research' AND e.day = ${day}::date
         AND e.occurred_at <= ${source.occurredAt.toISOString()}::timestamptz
         AND p = ANY(${idArray(productIds)})`);
    if (verified.rows.length !== productIds.length) return "not_verified";
    if (source.kind === "compare" && productIds.length < 2) return "not_verified";
    dedupeKey = [...productIds].sort((a, b) => a - b).join(":");
    const before = await tx.execute(sql`
      SELECT 1 FROM league_event
       WHERE user_id = ${userId} AND kind = ${source.kind} AND dedupe_key = ${dedupeKey}`);
    if (before.rows.length > 0) return "duplicate";
    if (!taken.has("action")) {
      slot = "action";
      lp = rules.lp.action;
    }
  }

  await tx.execute(sql`
    INSERT INTO league_event (user_id, kind, source_key, dedupe_key, product_ids, counted, slot,
                              lp, occurred_at, day, week_start, rules_version, flavor)
    VALUES (${userId}, ${source.kind}, ${source.sourceKey}, ${dedupeKey}, ${idArray(productIds)},
            ${counted}, ${slot}, ${lp}, ${source.occurredAt.toISOString()}::timestamptz,
            ${day}::date, ${weekStart}::date, ${rules.version},
            ${source.kind === "research" ? (source.flavor ?? "text") : null})
    ON CONFLICT DO NOTHING`);
  // Kapatilmis bir haftaya gec gelen kayit: haftalar bir sonraki okumada yeniden hesaplanir.
  if (member.settledKey && weekStart < member.settledKey.slice(0, 10)) {
    member.settledKey = null;
    await tx.execute(sql`UPDATE league_member SET settled_key = NULL WHERE user_id = ${userId}`);
  }
  if (!counted) return "repeat";
  return lp > 0 ? "awarded" : "recorded";
}

export interface WeekTotals {
  lp: number;
  activeDays: number;
}

export async function loadWeekTotals(
  db: Database,
  userId: number,
): Promise<Map<string, WeekTotals>> {
  const result = await db.execute<{ week_start: string; lp: string; days: string }>(sql`
    SELECT week_start::text AS week_start, sum(lp) AS lp,
           count(DISTINCT day) FILTER (WHERE kind = 'research' AND counted) AS days
      FROM league_event WHERE user_id = ${userId}
     GROUP BY week_start`);
  return new Map(
    result.rows.map((row) => [
      row.week_start,
      { lp: Number(row.lp), activeDays: Number(row.days) },
    ]),
  );
}

/**
 * Biten haftalari katilim haftasindan itibaren SIRAYLA yeniden oynatir (saf kural + hareketler).
 * Boylece kacirilan haftalar, gec gelen kaynak ve yeniden calisma ayni sonucu verir: yalniz
 * degisen satir yazilir ve `revision` artar; rozet ikinci kez olusmaz. Kilit altinda cagrilir.
 */
async function settleWeeks(
  tx: Database,
  member: LeagueMemberRow,
  now: Date,
  env: Env,
): Promise<LeagueMemberRow> {
  const currentWeek = weekStartOf(istanbulDay(now));
  const totals = await loadWeekTotals(tx, member.userId);
  const exempt = leagueExemptWeeks(env);
  const stored = await tx.execute<{ week_start: string; row: string }>(sql`
    SELECT week_start::text AS week_start,
           concat_ws(':', league_before, league_after, lp, active_days, outcome) AS row
      FROM league_week WHERE user_id = ${member.userId}`);
  const known = new Map(stored.rows.map((row) => [row.week_start, row.row]));
  let league = 0;
  let best = 0;
  for (
    let week = weekStartOf(istanbulDay(member.joinedAt));
    week < currentWeek;
    week = addDays(week, 7)
  ) {
    const rules = rulesForWeek(week);
    const tier = tierOf(rules, league);
    const { lp, activeDays } = totals.get(week) ?? { lp: 0, activeDays: 0 };
    const result = evaluateWeek(rules, { league, lp, activeDays, exempt: exempt.has(week) });
    const next = [league, result.leagueAfter, lp, activeDays, result.outcome].join(":");
    if (known.get(week) !== next) {
      await tx.execute(sql`
      INSERT INTO league_week AS w (user_id, week_start, league_before, league_after, lp,
             active_days, keep_lp, promote_lp, promote_days, outcome, peak, rules_version,
             settled_at)
      VALUES (${member.userId}, ${week}::date, ${league}, ${result.leagueAfter}, ${lp},
              ${activeDays}, ${tier.keepLp}, ${tier.promoteLp}, ${tier.promoteDays},
              ${result.outcome}, ${result.peak}, ${rules.version},
              ${now.toISOString()}::timestamptz)
      ON CONFLICT (user_id, week_start) DO UPDATE
         SET league_before = EXCLUDED.league_before, league_after = EXCLUDED.league_after,
             lp = EXCLUDED.lp, active_days = EXCLUDED.active_days, keep_lp = EXCLUDED.keep_lp,
             promote_lp = EXCLUDED.promote_lp, promote_days = EXCLUDED.promote_days,
             outcome = EXCLUDED.outcome, peak = EXCLUDED.peak, revision = w.revision + 1,
             settled_at = EXCLUDED.settled_at
       WHERE (w.league_before, w.league_after, w.lp, w.active_days, w.outcome)
             IS DISTINCT FROM (EXCLUDED.league_before, EXCLUDED.league_after, EXCLUDED.lp,
                               EXCLUDED.active_days, EXCLUDED.outcome)`);
    }
    league = result.leagueAfter;
    if (league > best) {
      best = league;
      await tx.execute(sql`
        INSERT INTO league_badge (user_id, league, reached_at)
        VALUES (${member.userId}, ${league},
                ${startOfDay(addDays(week, 7)).toISOString()}::timestamptz)
        ON CONFLICT DO NOTHING`);
    }
  }
  const bestLeague = Math.max(member.bestLeague, best);
  const settledKey = settleKey(now, env);
  await tx.execute(sql`
    UPDATE league_member SET league = ${league}, best_league = ${bestLeague},
           settled_key = ${settledKey}, updated_at = ${now.toISOString()}::timestamptz
     WHERE user_id = ${member.userId}`);
  return { ...member, league, bestLeague, settledKey };
}

/** Icinde bulunulan hafta, kural surumu ve kapali hafta listesi degisince yeniden hesaplanir. */
function settleKey(now: Date, env: Env): string {
  const week = weekStartOf(istanbulDay(now));
  return `${week}|${rulesForWeek(week).version}|${[...leagueExemptWeeks(env)].sort().join(",")}`;
}

const reconcileDue = (member: LeagueMemberRow, now: Date): boolean =>
  !member.reconciledAt || now.getTime() - member.reconciledAt.getTime() >= RECONCILE_EVERY_MS;

interface ResearchRow extends Record<string, unknown> {
  conversation_id: string;
  user_message_seq: number;
  occurred_at: Date | string;
  items: { productId: number }[] | null;
  intent: SignatureIntent | null;
  flavor: "text" | "image" | "link" | null;
}

export const turnSourceKey = (conversationId: string, userSeq: number): string =>
  `msg:${conversationId}:${userSeq}`;

const toResearchSource = (userId: number, row: ResearchRow): LeagueSource => ({
  kind: "research",
  userId,
  sourceKey: turnSourceKey(row.conversation_id, Number(row.user_message_seq)),
  occurredAt: new Date(row.occurred_at),
  productIds: (row.items ?? []).map((item) => Number(item.productId)),
  intent: row.intent ?? {},
  flavor: row.flavor ?? "text",
});

/**
 * Sonuc snapshot'larindan arastirma kaynaklari. Sayilmayanlar: urunsuz sonuc, filtre/siralama
 * eylemi, onceki aramaya donus ve gecmis turun sonradan acilmasi.
 */
async function snapshotSources(
  db: Database,
  userId: number,
  filter: ReturnType<typeof sql>,
): Promise<LeagueSource[]> {
  const result = await db.execute<ResearchRow>(sql`
    SELECT c.id AS conversation_id, t.user_message_seq, r.completed_at AS occurred_at, r.items,
           am.payload->'intent' AS intent,
           CASE WHEN um.payload ? 'attachmentId' THEN 'image' ELSE 'text' END AS flavor
      FROM conversation c
      JOIN chat_turn t ON t.conversation_id = c.id
      JOIN chat_turn_result r
        ON r.turn_id = t.id AND r.view_key = 'secilen:1' AND r.state = 'ready'
      JOIN chat_message um ON um.conversation_id = c.id AND um.seq = t.user_message_seq
      JOIN chat_message am ON am.conversation_id = c.id AND am.seq = t.user_message_seq + 1
                          AND am.kind = 'search'
     WHERE c.user_id = ${userId} AND ${filter}
       AND r.items IS NOT NULL AND jsonb_array_length(r.items) > 0
       AND r.completed_at - um.created_at <= ${RESEARCH_MAX_DELAY}::interval
       AND (um.payload IS NULL OR NOT (um.payload ?| array['action', 'restoredFromSeq']))
     ORDER BY r.completed_at`);
  return result.rows.map((row) => toResearchSource(userId, row));
}

/** Sohbet ici arastirma kosusu (kartlar kosudan gelir). */
async function researchRunSources(
  db: Database,
  userId: number,
  filter: ReturnType<typeof sql>,
): Promise<LeagueSource[]> {
  const result = await db.execute<ResearchRow>(sql`
    SELECT run.conversation_id, run.user_message_seq, run.finished_at AS occurred_at,
           (SELECT jsonb_agg(jsonb_build_object('productId', v::bigint))
              FROM jsonb_each(run.plan->'products') e, jsonb_array_elements_text(e.value) v) AS items,
           am.payload->'intent' AS intent,
           CASE WHEN um.payload ? 'attachmentId' THEN 'image'
                WHEN am.payload ? 'link' THEN 'link' ELSE 'text' END AS flavor
      FROM research_run run
      JOIN conversation c ON c.id = run.conversation_id
      JOIN chat_message am ON am.conversation_id = run.conversation_id AND am.seq = run.assistant_seq
      JOIN chat_message um ON um.conversation_id = run.conversation_id
                          AND um.seq = run.user_message_seq
     WHERE run.user_id = ${userId} AND run.status = 'done' AND ${filter}
       AND jsonb_typeof(run.plan->'products') = 'object'
     ORDER BY run.finished_at`);
  return result.rows
    .filter((row) => (row.items?.length ?? 0) > 0)
    .map((row) => toResearchSource(userId, row));
}

/** Kaydedilmemis kaynaklari bulur (son 14 gun ve katilimdan sonra). Kilit altinda cagrilir. */
async function reconcile(tx: Database, member: LeagueMemberRow, now: Date): Promise<void> {
  const floor = new Date(
    Math.max(
      member.joinedAt.getTime(),
      now.getTime() - RECONCILE_DAYS * 86_400_000,
      (member.reconciledAt?.getTime() ?? 0) - RECONCILE_OVERLAP_MS,
    ),
  ).toISOString();
  const missing = (key: ReturnType<typeof sql>) =>
    sql`NOT EXISTS (SELECT 1 FROM league_event le
                     WHERE le.user_id = ${member.userId} AND le.source_key = ${key})`;
  const turnKey = (table: string) =>
    sql.raw(`'msg:' || ${table}.conversation_id::text || ':' || ${table}.user_message_seq::text`);

  const sources: LeagueSource[] = [
    ...(await snapshotSources(
      tx,
      member.userId,
      sql`c.last_message_at >= ${floor}::timestamptz AND r.completed_at >= ${floor}::timestamptz
          AND ${missing(turnKey("t"))}`,
    )),
    ...(await researchRunSources(
      tx,
      member.userId,
      sql`run.finished_at >= ${floor}::timestamptz AND ${missing(turnKey("run"))}`,
    )),
  ];

  const actions = await tx.execute<{
    kind: "save" | "alert" | "compare";
    source_key: string;
    product_ids: (string | number)[];
    created_at: Date | string;
  }>(sql`
    SELECT 'save' AS kind, 'save:' || s.id::text AS source_key, ARRAY[s.product_id] AS product_ids,
           s.created_at
      FROM saved_item s
     WHERE s.user_id = ${member.userId} AND s.created_at >= ${floor}::timestamptz
       AND ${missing(sql`'save:' || s.id::text`)}
    UNION ALL
    SELECT 'alert', 'alert:' || a.id::text, ARRAY[a.product_id], a.created_at FROM alert a
     WHERE a.user_id = ${member.userId} AND a.created_at >= ${floor}::timestamptz
       AND a.kind = 'price_drop' AND ${missing(sql`'alert:' || a.id::text`)}
    UNION ALL
    SELECT 'compare', ${sql.raw(COMPARE_KEY)}, c.product_ids, c.created_at FROM league_comparison c
     WHERE c.user_id = ${member.userId} AND c.created_at >= ${floor}::timestamptz
       AND ${missing(sql.raw(COMPARE_KEY))}`);
  for (const row of actions.rows) {
    sources.push({
      kind: row.kind,
      userId: member.userId,
      sourceKey: row.source_key,
      occurredAt: new Date(row.created_at),
      productIds: row.product_ids.map(Number),
    });
  }

  // Zaman sirasi: urun islemi ancak kendisinden onceki arastirmayla dogrulanir.
  sources.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  for (const source of sources) await writeEvent(tx, member, source);
  member.reconciledAt = now;
  await tx.execute(sql`
    UPDATE league_member SET reconciled_at = ${now.toISOString()}::timestamptz
     WHERE user_id = ${member.userId}`);
}

/** Kaydi (ve gerekiyorsa uyeligi) olusturur, kacanlari telafi eder, biten haftalari kapatir. */
export async function syncLeague(
  db: Database,
  userId: number,
  now: Date = new Date(),
  env: Env = process.env,
): Promise<LeagueMemberRow> {
  // Sik yol: yapilacak is yoksa tek okuma; islem ve kilit acilmaz.
  const current = await readMember(db, userId);
  if (current && !reconcileDue(current, now) && current.settledKey === settleKey(now, env)) {
    return current;
  }
  return db.transaction(async (raw) => {
    const tx = raw as unknown as Database;
    await lockUser(tx, userId);
    const member = await ensureMember(tx, userId, now);
    if (reconcileDue(member, now)) await reconcile(tx, member, now);
    if (member.settledKey === settleKey(now, env)) return member;
    return settleWeeks(tx, member, now, env);
  });
}

export async function recordLeagueSource(
  db: Database,
  source: LeagueSource,
): Promise<RecordOutcome> {
  const outcome = await db.transaction(async (raw) => {
    const tx = raw as unknown as Database;
    await lockUser(tx, source.userId);
    const member = await ensureMember(tx, source.userId, source.occurredAt);
    return writeEvent(tx, member, source);
  });
  await quietly("mp", () => syncMp(db, source.userId, { force: true, since: source.occurredAt }));
  if (source.kind === "research" && isInviteMpEnabled()) {
    // Davet eden, davetlinin adimini 5 dakikalik eslemeyi beklemeden gorur.
    await quietly("mp-invite", async () => {
      const found = await db.execute<{ inviter_user_id: string }>(sql`
        SELECT inviter_user_id FROM referral
         WHERE invitee_user_id = ${source.userId} AND inviter_user_id IS NOT NULL`);
      const inviter = found.rows[0];
      if (inviter) await syncMp(db, Number(inviter.inviter_user_id), { force: true });
    });
  }
  return outcome;
}

async function quietly(label: string, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    console.error(`[lig] ${label}`, error instanceof Error ? error.name : "unknown");
  }
}

const switchedOn = (env: Env) => env.LEAGUE_ENABLED === "on";

/** Sonuc snapshot'i tamamlandi. */
export async function noteLeagueTurnResult(
  db: Database,
  turnId: string,
  env: Env = process.env,
): Promise<void> {
  if (!switchedOn(env)) return;
  await quietly("research", async () => {
    const owner = await db.execute<{ user_id: string }>(sql`
      SELECT c.user_id FROM chat_turn t JOIN conversation c ON c.id = t.conversation_id
       WHERE t.id = ${turnId}::uuid`);
    const userId = Number(owner.rows[0]?.user_id);
    if (!userId || !isLeagueEnabled(userId, env)) return;
    for (const source of await snapshotSources(db, userId, sql`t.id = ${turnId}::uuid`)) {
      await recordLeagueSource(db, source);
    }
  });
}

/** Sohbet ici arastirma kosusu urun kartiyla bitti. */
export async function noteLeagueResearchRun(
  db: Database,
  runId: string,
  userId: number,
  env: Env = process.env,
): Promise<void> {
  if (!isLeagueEnabled(userId, env)) return;
  await quietly("research run", async () => {
    for (const source of await researchRunSources(db, userId, sql`run.id = ${runId}::uuid`)) {
      await recordLeagueSource(db, source);
    }
  });
}

/** Sohbette urun baglantisinin sonuc blogu urun karti uretti. */
export async function noteLeagueLinkResult(
  db: Database,
  input: {
    userId: number;
    conversationId: string;
    messageSeq: number;
    productIds: readonly number[];
  },
  env: Env = process.env,
): Promise<void> {
  if (!isLeagueEnabled(input.userId, env) || input.productIds.length === 0) return;
  await quietly("link", async () => {
    // Ilk cizim: mesajdan hemen sonra. Eski sohbeti acmak puan vermez.
    const result = await db.execute<{ url: string | null; occurred_at: Date | string }>(sql`
      SELECT am.payload->'link'->>'normalizedUrl' AS url, now() AS occurred_at
        FROM conversation c
        JOIN chat_message am ON am.conversation_id = c.id AND am.seq = ${input.messageSeq}
        JOIN chat_message um ON um.conversation_id = c.id AND um.seq = ${input.messageSeq - 1}
       WHERE c.id = ${input.conversationId}::uuid AND c.user_id = ${input.userId}
         AND now() - um.created_at <= ${RESEARCH_MAX_DELAY}::interval`);
    const row = result.rows[0];
    if (!row?.url) return;
    await recordLeagueSource(db, {
      kind: "research",
      userId: input.userId,
      sourceKey: turnSourceKey(input.conversationId, input.messageSeq - 1),
      occurredAt: new Date(row.occurred_at),
      productIds: input.productIds,
      intent: { exact: signatureKey(researchSignature({ query: row.url })) },
      flavor: "link",
    });
  });
}

/** Favori ya da fiyat alarmi yeni satir acti. */
export async function noteLeagueProductAction(
  db: Database,
  input: { userId: number; kind: "save" | "alert"; rowId: number; productId: number },
  env: Env = process.env,
): Promise<void> {
  if (!isLeagueEnabled(input.userId, env)) return;
  await quietly(input.kind, async () => {
    await recordLeagueSource(db, {
      kind: input.kind,
      userId: input.userId,
      sourceKey: `${input.kind}:${input.rowId}`,
      occurredAt: new Date(),
      productIds: [input.productId],
    });
  });
}

/** Iki ya da uc farkli gercek urunun karsilastirmasi basariyla dondu. */
export async function noteLeagueComparison(
  db: Database,
  input: { userId: number; productIds: readonly number[] },
  env: Env = process.env,
): Promise<void> {
  if (!isLeagueEnabled(input.userId, env)) return;
  const ids = [...new Set(input.productIds)].sort((a, b) => a - b);
  if (ids.length < 2) return;
  await quietly("compare", async () => {
    // Once kalici kaynak (ayri yazim), sonra puan: ikincisi duserse uzlastirma telafi eder.
    const day = istanbulDay();
    await db.execute(sql`
      INSERT INTO league_comparison (user_id, product_ids, day)
      VALUES (${input.userId}, ${idArray(ids)}, ${day}::date)
      ON CONFLICT DO NOTHING`);
    await recordLeagueSource(db, {
      kind: "compare",
      userId: input.userId,
      sourceKey: `compare:${day}:${ids.join(":")}`,
      occurredAt: new Date(),
      productIds: ids,
    });
  });
}
