/**
 * Sohbet gecikme ve model kullanim ozeti (karar 0244, `chat_turn_metric`). Yalniz toplamlar:
 * kullanici, konusma ya da mesaj gosterilmez. Yonetim `ai.read` ile okur.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";

export interface LatencyPercentiles {
  p50: number | null;
  p95: number | null;
  p99: number | null;
}

export interface ChatLatencyRow extends LatencyPercentiles {
  kind: "turn" | "action" | "view";
  route: string | null;
  count: number;
  avgModelCalls: number;
  avgInputTokens: number;
  avgOutputTokens: number;
}

export interface ChatStageRow extends LatencyPercentiles {
  stage: string;
  count: number;
}

export interface ChatLatencyOverview {
  windowDays: number;
  rows: ChatLatencyRow[];
  /** Yalniz model turlarinin asama kirilimi. */
  stages: ChatStageRow[];
  /** Sohbet model cagrilarinin HTTP suresi (`api_usage.latency_ms`). */
  modelCall: LatencyPercentiles & { count: number };
}

const toNum = (value: unknown): number | null =>
  value === null || value === undefined ? null : Math.round(Number(value));

export async function getChatLatencyOverview(
  db: Database,
  windowDays = 7,
): Promise<ChatLatencyOverview> {
  const days = Math.min(90, Math.max(1, Math.floor(windowDays)));
  const since = sql`now() - make_interval(days => ${days})`;
  const [rows, stages, calls] = await Promise.all([
    db.execute<Record<string, unknown>>(sql`
      SELECT kind, route, count(*)::int AS n,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY v) AS p50,
             percentile_cont(0.95) WITHIN GROUP (ORDER BY v) AS p95,
             percentile_cont(0.99) WITHIN GROUP (ORDER BY v) AS p99,
             avg(model_calls)::float AS calls, avg(input_tokens)::float AS tin,
             avg(output_tokens)::float AS tout
        FROM (SELECT kind, route, model_calls, input_tokens, output_tokens,
                     COALESCE(stage_ms->>'total', stage_ms->>'search')::numeric AS v
                FROM chat_turn_metric WHERE created_at >= ${since}) m
       GROUP BY kind, route ORDER BY kind, n DESC
    `),
    db.execute<Record<string, unknown>>(sql`
      SELECT e.key AS stage, count(*)::int AS n,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY e.value::numeric) AS p50,
             percentile_cont(0.95) WITHIN GROUP (ORDER BY e.value::numeric) AS p95,
             percentile_cont(0.99) WITHIN GROUP (ORDER BY e.value::numeric) AS p99
        FROM chat_turn_metric m, jsonb_each_text(m.stage_ms) e
       WHERE m.kind = 'turn' AND m.created_at >= ${since}
       GROUP BY e.key ORDER BY p95 DESC NULLS LAST
    `),
    db.execute<Record<string, unknown>>(sql`
      SELECT count(*)::int AS n,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms) AS p50,
             percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) AS p95,
             percentile_cont(0.99) WITHIN GROUP (ORDER BY latency_ms) AS p99
        FROM api_usage
       WHERE created_at >= ${since} AND latency_ms IS NOT NULL
         AND operation LIKE 'chat%'
    `),
  ]);
  const call = calls.rows[0] ?? {};
  return {
    windowDays: days,
    rows: rows.rows.map((r) => ({
      kind: r.kind as ChatLatencyRow["kind"],
      route: (r.route as string | null) ?? null,
      count: Number(r.n),
      p50: toNum(r.p50),
      p95: toNum(r.p95),
      p99: toNum(r.p99),
      avgModelCalls: Math.round(Number(r.calls ?? 0) * 100) / 100,
      avgInputTokens: Math.round(Number(r.tin ?? 0)),
      avgOutputTokens: Math.round(Number(r.tout ?? 0)),
    })),
    stages: stages.rows.map((r) => ({
      stage: String(r.stage),
      count: Number(r.n),
      p50: toNum(r.p50),
      p95: toNum(r.p95),
      p99: toNum(r.p99),
    })),
    modelCall: {
      count: Number(call.n ?? 0),
      p50: toNum(call.p50),
      p95: toNum(call.p95),
      p99: toNum(call.p99),
    },
  };
}
