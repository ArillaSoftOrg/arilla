/**
 * Karar 0283 asama 6: GERCEK model kalibrasyon kosusu. DB, uretim, yazma YOK.
 *
 *   GEMINI_API_KEY=... node --experimental-transform-types --no-warnings \
 *     scripts/clarify-real-eval.ts --max-calls 110 --max-usd 0.23 --out <dizin> [--ids a,b] [--dry]
 *
 * `--dry`: model cagrilmaz (kayitli sahte ciktilarla yalniz akis denenir). Gercek kosu icin ANAHTAR
 * ve IKI tavan (`--max-calls`, `--max-usd`) zorunludur. Tavan sertligi: her cagri ONCESI
 * "harcanan + en kotu durum <= max-usd" ve "cagri < max-calls" sorulur; tek deneme (yeniden
 * deneme yok). Anahtar hicbir yere yazilmaz ya da basilmaz. Cikti: <out>/records.json (ham
 * model ciktilari + kararlar + otomatik bayraklar) ve <out>/summary.json.
 * Kabul olcutleri: `src/clarification/eval/real-model-criteria.md` (sonuclardan once yazildi).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ClarifyQuestion } from "../src/chat/contract.ts";
import type { SearchIntent } from "../src/chat/intent.ts";
import { mergeSearchIntent } from "../src/chat/intent.ts";
import {
  GeminiChatInterpreter,
  type InterpretRequest,
  interpretTurn,
  type TranscriptMessage,
  type UserInput,
} from "../src/chat/interpreter.ts";
import { decideNextStep } from "../src/chat/next-step.ts";
import {
  REAL_SCENARIOS,
  type RealScenario,
  type RealStep,
  type StepExpect,
} from "../src/clarification/eval/real-model-set.ts";
import { canonicalFacet } from "../src/clarification/facets.ts";
import { buildLedger } from "../src/clarification/ledger.ts";
import {
  type LedgerMessage,
  ledgerEventsFromMessages,
} from "../src/clarification/ledger-events.ts";
import { isSaneBudgetQuestion } from "../src/clarification/options.ts";
import type { FacetProfileView } from "../src/clarification/policy.ts";
import { CapTracker, costUsdMicros, priceRule } from "../src/eval/chat-answer-pilot.ts";
import type { LlmCall, LlmClient, LlmJsonRequest } from "../src/llm/client.ts";
import { getLlmClient } from "../src/llm/gemini.ts";

process.env.CHAT_CLARIFY_V2 = "on";
process.env.CHAT_MODEL_QUESTION = "on";

const POLLUTED: FacetProfileView = {
  productCount: 5000,
  priceP10: 9_900,
  priceP25: 36_600,
  priceP50: 67_900,
  priceP75: 106_500,
  priceP90: 250_000,
  topBrands: [],
  brandFill: 0,
  attributes: {},
};

function refuse(message: string): never {
  process.stderr.write(`refused: ${message}\n`);
  process.exit(2);
}

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const dry = process.argv.includes("--dry");
const maxCalls = Number(arg("max-calls"));
const maxUsd = Number(arg("max-usd"));
const outDir = arg("out");
const ids = arg("ids")?.split(",");
const setFilter = arg("set");
const concurrency = Number(arg("concurrency") ?? 3);
if (!outDir) refuse("--out missing");
if (!dry) {
  if (!process.env.GEMINI_API_KEY?.trim()) refuse("GEMINI_API_KEY missing");
  if (!Number.isFinite(maxCalls) || maxCalls <= 0) refuse("--max-calls required");
  if (!Number.isFinite(maxUsd) || maxUsd <= 0 || maxUsd > 0.25)
    refuse("--max-usd required (<=0.25)");
}

const rule = priceRule();
const tracker = new CapTracker(dry ? 1000 : maxCalls, dry ? 1 : maxUsd, rule);
const callLog: {
  inputTokens: number;
  outputTokens: number;
  thoughtTokens: number;
  micros: number;
}[] = [];

/** Sert tavanli sarmalayici: tek deneme, her cagri oncesi en kotu durum denetimi. */
class CappedClient implements LlmClient {
  constructor(private readonly inner: LlmClient) {}
  get modelVersion(): string {
    return this.inner.modelVersion;
  }
  async generateJson(request: LlmJsonRequest, options: { onCall?: (call: LlmCall) => void } = {}) {
    const estimate = Math.ceil(
      (request.systemInstruction.length +
        request.input.length +
        JSON.stringify(request.schema).length) /
        3,
    );
    if (!tracker.allow(estimate)) throw new Error("cap_reached");
    tracker.record(1, 0);
    return this.inner.generateJson(request, {
      onCall: (call) => {
        const usage = call.usage;
        const micros = usage
          ? costUsdMicros(
              {
                inputTokens: usage.inputTokens,
                outputTokens: usage.outputTokens,
                thoughtTokens: usage.thoughtTokens,
              },
              rule,
            )
          : costUsdMicros({ inputTokens: estimate, outputTokens: 0, thoughtTokens: 0 }, rule);
        tracker.spentMicros += micros;
        callLog.push({
          inputTokens: usage?.inputTokens ?? estimate,
          outputTokens: usage?.outputTokens ?? 0,
          thoughtTokens: usage?.thoughtTokens ?? 0,
          micros,
        });
        options.onCall?.(call);
      },
    });
  }
}

const client: LlmClient = dry
  ? {
      modelVersion: "dry",
      async generateJson() {
        return {
          value: {
            action: "search",
            message: "Arıyorum.",
            intent: { reset: true, clear: false, remove: [], query: "deneme" },
          },
          usage: { inputTokens: 1, outputTokens: 1, thoughtTokens: 0, totalTokens: 2 },
          modelVersion: "dry",
        };
      },
    }
  : new CappedClient(getLlmClient(process.env, { maxAttempts: 1, timeoutMs: 40_000 }));
const interpreter = new GeminiChatInterpreter(client);

interface StepRecord {
  scenario: string;
  set: "A" | "B" | "C";
  index: number;
  step: { t: RealStep["t"]; text?: string; picked?: string };
  skipped?: "no_pending";
  rawAction?: string;
  rawQuestion?: {
    title: string;
    facet: string;
    importance?: number;
    mode?: string;
    options: string[];
  };
  suggested?:
    | { facet: string; importance?: number; mode?: string; options: string[] }
    | "rejected"
    | null;
  source?: string;
  fallbackReason?: string | null;
  modelError?: string;
  decision?: { ask: boolean; reason?: string; source?: string; facet?: string };
  question?: {
    title: string;
    facet: string;
    mode?: string;
    importance?: number;
    options: { label: string; description?: string; any?: boolean; share?: number }[];
    message: string;
  };
  intentQuery?: string | null;
  flags: string[];
  expect: StepExpect;
}

const ANY_RE = /fark etmez|farketmez|önemli değil|hepsi/i;
const BAND_RE = /\d/;

function overlap(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 1;
  const set = new Set(a.map((value) => value.toLocaleLowerCase("tr-TR")));
  const hits = b.filter((value) => set.has(value.toLocaleLowerCase("tr-TR"))).length;
  return hits / Math.min(a.length, b.length);
}

async function runScenario(scenario: RealScenario): Promise<StepRecord[]> {
  const records: StepRecord[] = [];
  const messages: TranscriptMessage[] = [];
  const lmsgs: LedgerMessage[] = [];
  let current: SearchIntent | null = null;
  let pending: ClarifyQuestion | null = null;
  let trailing = 0;
  const askedOpts: Record<string, string[][]> = {};
  const skippedFacets = new Set<string>();
  let delegated = false;
  let stepNo = 0;
  for (const step of scenario.steps) {
    const record: StepRecord = {
      scenario: scenario.id,
      set: scenario.set,
      index: stepNo++,
      step: { t: step.t },
      flags: [],
      expect: step.exp,
    };
    records.push(record);
    let input: UserInput;
    let userText = "";
    let skipPending: string | null = null;
    if (step.t === "text" || step.t === "delegate") {
      userText = step.t === "text" ? step.text : "bilmiyorum, sen karar ver";
      input = { kind: "text", text: userText };
      messages.push({ role: "user", kind: "text", text: userText });
      lmsgs.push({ role: "user", kind: "text", content: userText });
      if (step.t === "delegate") delegated = true;
    } else if (!pending) {
      record.skipped = "no_pending";
      continue;
    } else if (step.t === "skip") {
      skipPending = pending.facet ?? pending.id;
      input = { kind: "skip", questionId: pending.id };
      userText = "(atla)";
      messages.push({ role: "user", kind: "skip", text: "" });
      lmsgs.push({ role: "user", kind: "skip", content: "" });
      skippedFacets.add(canonicalFacet(skipPending));
    } else if (step.t === "custom") {
      userText = step.text;
      input = { kind: "text", text: userText };
      messages.push({ role: "user", kind: "text", text: userText });
      lmsgs.push({ role: "user", kind: "text", content: userText });
    } else {
      const real = pending.options.filter((option) => option.any !== true);
      const anyOption =
        step.t === "any"
          ? (pending.options.find((option) => option.any === true) ??
            pending.options.find((option) => ANY_RE.test(option.label)))
          : undefined;
      const chosen = step.t === "any" ? anyOption : (real[step.index] ?? real[real.length - 1]);
      if (!chosen) {
        userText = "fark etmez";
        input = { kind: "text", text: userText };
        messages.push({ role: "user", kind: "text", text: userText });
        lmsgs.push({ role: "user", kind: "text", content: userText });
        delegated = true;
      } else {
        userText = chosen.label;
        input = {
          kind: "option",
          questionId: pending.id,
          value: chosen.value,
          label: chosen.label,
        };
        messages.push({ role: "user", kind: "option", text: chosen.label });
        lmsgs.push({ role: "user", kind: "option", content: chosen.label, value: chosen.value });
        if (step.t === "any" || chosen.any === true) delegated = true;
      }
      record.step.picked = userText;
    }
    if (step.t === "text" || step.t === "custom" || step.t === "delegate")
      record.step.text = userText;

    const request: InterpretRequest = {
      messages: [...messages],
      currentIntent: current,
      pendingQuestion: pending ? { id: pending.id, title: pending.title } : null,
      clarifyCount: trailing,
      input,
    };
    const outcome = await interpretTurn(interpreter, request, { modelAllowed: true });
    if (outcome.kind !== "turn") {
      record.modelError = outcome.code;
      record.flags.push("provider_error");
      // Akis surdurulemez: bekleyen soru kapanir.
      pending = null;
      trailing = 0;
      continue;
    }
    record.rawAction = outcome.turn.action;
    if (outcome.turn.action === "clarify") {
      const raw = outcome.turn.question;
      record.rawQuestion = {
        title: raw.title,
        facet: raw.facet ?? raw.id,
        importance: raw.importance,
        mode: raw.mode,
        options: raw.options.map((option) => option.label),
      };
    }
    if (outcome.turn.action === "search") {
      const suggested = outcome.turn.suggestedQuestion;
      record.suggested = suggested
        ? {
            facet: suggested.facet,
            importance: suggested.question.importance,
            mode: suggested.question.mode,
            options: suggested.question.options.map((option) => option.label),
          }
        : outcome.turn.suggestedQuestionRejected
          ? "rejected"
          : null;
    }
    record.source = outcome.source;
    record.fallbackReason = outcome.fallbackReason;
    if (outcome.modelError) {
      record.modelError = outcome.modelError.code;
      record.flags.push("schema_error");
    }
    const profile = scenario.profile === "polluted" ? POLLUTED : null;
    const decision = decideNextStep({
      turn: outcome.turn,
      request,
      profile,
      ledger: buildLedger(ledgerEventsFromMessages(lmsgs)),
    });
    const final = decision.turn;
    const asked = final.action === "clarify";
    record.decision = decision.ask
      ? { ask: true, source: decision.source, facet: decision.facet }
      : { ask: false, reason: decision.reason };

    if (final.action === "clarify") {
      const question = final.question;
      const facet = canonicalFacet(decision.ask ? decision.facet : (question.facet ?? question.id));
      record.question = {
        title: question.title,
        facet,
        ...(question.mode ? { mode: question.mode } : {}),
        ...(question.importance !== undefined ? { importance: question.importance } : {}),
        options: question.options.map((option) => ({
          label: option.label,
          ...(option.description ? { description: option.description } : {}),
          ...(option.any ? { any: true } : {}),
          ...(option.share !== undefined ? { share: option.share } : {}),
        })),
        message: final.message,
      };
      const labels = question.options.filter((o) => o.any !== true).map((o) => o.label);
      // ---- otomatik bayraklar ----
      const prior = askedOpts[facet] ?? [];
      if (prior.some((set) => overlap(set, labels) >= 0.5)) record.flags.push("repeat");
      if (skippedFacets.has(facet) && step.t !== "skip") record.flags.push("asked_after_skip");
      if (step.t === "skip" && skippedFacets.has(facet)) record.flags.push("asked_after_skip");
      if (delegated) record.flags.push("asked_after_delegate");
      if (question.mode !== "open" && (labels.length < 2 || labels.length > 6))
        record.flags.push("option_count");
      if (
        new Set(labels.map((label) => label.toLocaleLowerCase("tr-TR"))).size !== labels.length ||
        labels.some((label) => label.trim().length === 0 || label.length > 40)
      )
        record.flags.push("option_health");
      if (facet === "budget" && !isSaneBudgetQuestion(question)) record.flags.push("budget_insane");
      if (facet === "budget" && !labels.every((label) => BAND_RE.test(label)))
        record.flags.push("budget_no_amounts");
      if (step.exp.ask === "noask") record.flags.push("unnecessary");
      if (step.exp.facets && !step.exp.facets.map(canonicalFacet).includes(facet))
        record.flags.push("unlisted_facet");
      if (step.exp.forbid?.map(canonicalFacet).includes(facet))
        record.flags.push("forbidden_facet");
      askedOpts[facet] = [...prior, labels];
      messages.push({ role: "assistant", kind: "clarify", text: question.title });
      lmsgs.push({
        role: "assistant",
        kind: "clarify",
        question: {
          id: question.id,
          facet,
          options: question.options.map((o) => ({
            value: o.value,
            label: o.label,
            ...(o.any ? { any: true } : {}),
          })),
        },
      });
      pending = question;
      trailing += 1;
    } else if (final.action === "search") {
      if (step.exp.ask === "ask") record.flags.push("missed");
      const merged = mergeSearchIntent(current, final.intent);
      if (merged) current = merged;
      record.intentQuery = current?.query ?? null;
      messages.push({ role: "assistant", kind: "search", text: final.message });
      lmsgs.push({
        role: "assistant",
        kind: "search",
        intent: { query: current?.query ?? "" },
        relation: final.intent.relation ?? null,
      });
      if (final.intent.reset || final.intent.relation === "new_independent") {
        for (const key of Object.keys(askedOpts)) delete askedOpts[key];
        skippedFacets.clear();
        delegated = false;
      }
      pending = null;
      trailing = 0;
    }
    void asked;
  }
  return records;
}

async function main(): Promise<void> {
  mkdirSync(outDir as string, { recursive: true });
  const selected = REAL_SCENARIOS.filter(
    (scenario) => (!ids || ids.includes(scenario.id)) && (!setFilter || scenario.set === setFilter),
  );
  const queue = [...selected];
  const all: StepRecord[][] = [];
  const worker = async () => {
    for (;;) {
      const scenario = queue.shift();
      if (!scenario) return;
      if (tracker.stoppedBy) return;
      all.push(await runScenario(scenario));
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  const records = all
    .flat()
    .sort((a, b) =>
      a.scenario === b.scenario ? a.index - b.index : a.scenario < b.scenario ? -1 : 1,
    );
  const spent = tracker.spentMicros / 1_000_000;
  const summary = {
    mode: dry ? "dry" : "real",
    model: client.modelVersion,
    priceRule: rule.id,
    calls: callLog.length,
    attempts: tracker.calls,
    spentUsd: Number(spent.toFixed(5)),
    stoppedBy: tracker.stoppedBy,
    caps: { maxCalls: dry ? null : maxCalls, maxUsd: dry ? null : maxUsd },
    tokens: callLog.reduce(
      (acc, call) => ({
        input: acc.input + call.inputTokens,
        output: acc.output + call.outputTokens,
        thought: acc.thought + call.thoughtTokens,
      }),
      { input: 0, output: 0, thought: 0 },
    ),
    scenarios: selected.length,
    steps: records.length,
  };
  writeFileSync(join(outDir as string, "records.json"), `${JSON.stringify(records, null, 2)}\n`);
  writeFileSync(join(outDir as string, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(summary)}\n`);
}

main().catch((error) => {
  process.stderr.write(`failed: ${error instanceof Error ? error.name : "unknown"}\n`);
  process.exit(1);
});
