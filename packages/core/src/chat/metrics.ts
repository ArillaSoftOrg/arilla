/**
 * Sohbet tur metrikleri (karar 0244, migration 0134). Yalniz sayi: mesaj, sorgu, kimlik yok.
 * Yazim hatasi kullanici yanitini ETKILEMEZ (yutulur, sinif adiyla loglanir).
 */
import { chatTurnMetric, type Database } from "@arilla/db";
import type { LlmCall } from "../llm/client.ts";
import type { ChatTimings } from "./timing.ts";

export type TurnMetricKind = "turn" | "action" | "view";

export interface TurnMetricInput {
  kind: TurnMetricKind;
  turnId?: string | null;
  route?: string | null;
  outcome?: string | null;
  stageMs: Record<string, number>;
  modelCalls?: number;
  inputTokens?: number;
  outputTokens?: number;
}

const STAGE_KEY = /^[a-z_]{1,24}$/;

/** `chat.gemini` -> `gemini`; negatif/ondalik degerler temizlenir, en cok 16 anahtar. */
export function stageMsFromTimings(
  timings: ChatTimings | Record<string, number>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [raw, value] of Object.entries(timings)) {
    const key = raw.replace(/^chat\./, "");
    if (!STAGE_KEY.test(key) || typeof value !== "number" || !Number.isFinite(value)) continue;
    out[key] = Math.max(0, Math.round(value));
    if (Object.keys(out).length >= 16) break;
  }
  return out;
}

/** Cagrilarin token toplamlari. */
export function tokenTotals(calls: readonly LlmCall[]): { input: number; output: number } {
  let input = 0;
  let output = 0;
  for (const call of calls) {
    input += call.usage?.inputTokens ?? 0;
    output += (call.usage?.outputTokens ?? 0) + (call.usage?.thoughtTokens ?? 0);
  }
  return { input, output };
}

export async function recordTurnMetric(db: Database, metric: TurnMetricInput): Promise<void> {
  try {
    await db.insert(chatTurnMetric).values({
      kind: metric.kind,
      turnId: metric.turnId ?? null,
      route: metric.route?.slice(0, 40) ?? null,
      outcome: metric.outcome?.slice(0, 40) ?? null,
      stageMs: metric.stageMs,
      modelCalls: Math.min(10, Math.max(0, Math.floor(metric.modelCalls ?? 0))),
      inputTokens: Math.max(0, Math.floor(metric.inputTokens ?? 0)),
      outputTokens: Math.max(0, Math.floor(metric.outputTokens ?? 0)),
    });
  } catch (error) {
    console.error("[sohbet] metric write failed", error instanceof Error ? error.name : "unknown");
  }
}
