/**
 * Sohbet rehberi model/dusunme karsilastirmasi (karar 0308). GERCEK model cagirir (ucretli); DB'ye dokunmaz.
 *
 *   CHAT_GUIDANCE_BENCH_CONFIRM=yes CHAT_GUIDANCE_BENCH_MAX_USD=1 \
 *   CHAT_CLARIFY_V2=on CHAT_MODEL_QUESTION=on CHAT_SUBTYPE_INTENT=on CHAT_CLARIFY_POLICY=on \
 *   node --env-file=<GEMINI_API_KEY iceren dosya> --experimental-transform-types --no-warnings \
 *     scripts/chat-guidance-bench.ts <cikti-klasoru> <yargic-modeli> "<sorgu1>" "<sorgu2>" ...
 *
 * Ayarlar (`CHAT_GUIDANCE_BENCH_CONFIGS`): virgulle ayrilmis `model:dusunme` listesi, orn.
 * `gemini-3.1-flash-lite:minimal,gemini-3.1-flash-lite:low,gemini-3.8-flash:low`.
 *
 * Her (ayar x sorgu) icin tek yorumlayici turu calisir; ardindan YARGIC gecisi cevabi ayri bir model
 * cagrisiyla puanlar. Yargic de bir yapay zeka olduguna gore sonuclar `ai_preliminary`dir: dosyalarin
 * yanina insan dogrulama paketi (`human-review.md`) yazilir.
 *
 * Muhasebe ayri raporlanir:
 *  - mantiksal cagri: urun turu basina (yorumlayici) ve yargic cagrilari ayri sayilir;
 *  - fiziksel istek: saglayiciya giden her HTTP denemesi (yeniden denemeler dahil);
 *  - token: girdi / cikti / dusunme;
 *  - maliyet: liste fiyatindan USD (resmi kural, `pricing.ts`); TL, `LLM_COST_TRY_PER_USD` verilirse.
 *
 * Harcama guvenligi: onay degiskeni yok ya da USD tavani asilirsa DURUR (varsayilan 1 USD).
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { validateGuidance } from "../src/chat/guidance/guidance.ts";
import { GeminiChatInterpreter, interpretTurn } from "../src/chat/interpreter.ts";
import type { LlmCall } from "../src/llm/client.ts";
import { GeminiClient } from "../src/llm/gemini.ts";
import { findLlmPriceRule } from "../src/llm/pricing.ts";

if (process.env.CHAT_GUIDANCE_BENCH_CONFIRM !== "yes") {
  process.stdout.write("reddedildi: CHAT_GUIDANCE_BENCH_CONFIRM=yes gerekir\n");
  process.exit(2);
}
const apiKey = process.env.GEMINI_API_KEY?.trim();
const [outDir, judgeModel, ...queries] = process.argv.slice(2);
if (!apiKey || !outDir || !judgeModel || queries.length === 0) {
  process.stdout.write("kullanim: <klasor> <yargic-modeli> <sorgu>...\n");
  process.exit(2);
}
const maxUsd = Number(process.env.CHAT_GUIDANCE_BENCH_MAX_USD ?? "1");
const configs = (
  process.env.CHAT_GUIDANCE_BENCH_CONFIGS ??
  "gemini-3.1-flash-lite:minimal,gemini-3.1-flash-lite:low,gemini-3.8-flash:low"
)
  .split(",")
  .map((part) => {
    const [model, thinking] = part.trim().split(":");
    return { id: part.trim(), model: model as string, thinking: (thinking ?? "minimal") as never };
  });
const fx = Number(process.env.LLM_COST_TRY_PER_USD ?? "0");

mkdirSync(outDir, { recursive: true });

/** Liste fiyatindan USD (mikro): girdi + (cikti + dusunme). Kural yoksa null: 0 uydurulmaz. */
function usdMicros(call: LlmCall): number | null {
  const rule = findLlmPriceRule(call.modelVersion, new Date());
  const usage = call.usage;
  if (!rule || !usage) return null;
  const out = usage.outputTokens + usage.thoughtTokens;
  return Math.ceil(
    (usage.inputTokens * rule.inputUsdMicrosPerMTok + out * rule.outputUsdMicrosPerMTok) / 1e6,
  );
}

interface Account {
  logicalCalls: number;
  physicalRequests: number;
  inputTokens: number;
  outputTokens: number;
  thoughtTokens: number;
  usdMicros: number;
  unpriced: number;
}
const emptyAccount = (): Account => ({
  logicalCalls: 0,
  physicalRequests: 0,
  inputTokens: 0,
  outputTokens: 0,
  thoughtTokens: 0,
  usdMicros: 0,
  unpriced: 0,
});
function addCalls(acc: Account, calls: readonly LlmCall[]): void {
  acc.logicalCalls += 1;
  acc.physicalRequests += calls.length;
  for (const call of calls) {
    acc.inputTokens += call.usage?.inputTokens ?? 0;
    acc.outputTokens += call.usage?.outputTokens ?? 0;
    acc.thoughtTokens += call.usage?.thoughtTokens ?? 0;
    const cost = usdMicros(call);
    if (cost === null) acc.unpriced += 1;
    else acc.usdMicros += cost;
  }
}

const JUDGE_SCHEMA = {
  type: "object",
  properties: {
    technical_accuracy: { type: "integer" },
    reasoning_depth: { type: "integer" },
    purchase_decision_value: { type: "integer" },
    natural_turkish: { type: "integer" },
    genericness: { type: "integer" },
    unnecessary_clarification: { type: "boolean" },
    mixed_address: { type: "boolean" },
    factual_problems: { type: "array", items: { type: "string" } },
    overclaims: { type: "array", items: { type: "string" } },
    verdict: { type: "string" },
  },
  required: [
    "technical_accuracy",
    "reasoning_depth",
    "purchase_decision_value",
    "natural_turkish",
    "genericness",
    "unnecessary_clarification",
    "mixed_address",
    "factual_problems",
    "overclaims",
    "verdict",
  ],
};
const JUDGE_SYSTEM = [
  "Sen bir alisveris danismani cevabinin titiz degerlendiricisisin. Kullanici bir urun turu yazdi; asistan genel bilgi ve (gerekirse) bir soru yazdi. Katalog urunu YOKTUR; urune ozgu degerlendirme beklenmez.",
  "Puanlar 1-5 tam sayi (5 en iyi), genericness haric: genericness 1 = somut ve ayirt edici, 5 = her urune uyan yuzeysel/jenerik.",
  "technical_accuracy: yazilan her teknik iddia gercekte dogru mu, kosulsuz ya da asiri genelleme var mi? Emin degilsen dusuk puan ver ve factual_problems'e somut cumleyi yaz. Tek bir nominal degerin sonucu belirledigi gibi sunulmasi (kosul/kayip/etken belirtmeden) overclaims'e yazilir.",
  "reasoning_depth: kavram aciklama, teknoloji karsilastirma, senaryo ve karar olcutu gerekcelendirme var mi. purchase_decision_value: kullanici bu cevapla daha iyi karar verir mi. natural_turkish: dogal, akici, tutarli Turkce. unnecessary_clarification: soru, genel bilgi ve arama sonuclarina ragmen gereksiz mi (soru yoksa false). mixed_address: ayni cevapta sen/siz karisiyor mu.",
  "Yalniz JSON dondur.",
].join("\n");

const judgeClient = new GeminiClient(apiKey, { model: judgeModel, thinkingLevel: "low" });
const judgeAccount = emptyAccount();
const productAccount = new Map<string, Account>(configs.map((c) => [c.id, emptyAccount()]));
const totalUsd = () =>
  [...productAccount.values(), judgeAccount].reduce((sum, a) => sum + a.usdMicros, 0) / 1e6;

const rows: Record<string, unknown>[] = [];
writeFileSync(join(outDir, "results.jsonl"), "");

outer: for (const config of configs) {
  const client = new GeminiClient(apiKey, { model: config.model, thinkingLevel: config.thinking });
  const interpreter = new GeminiChatInterpreter(client);
  for (const query of queries) {
    if (totalUsd() > maxUsd) {
      process.stdout.write(`USD tavani asildi (${maxUsd}); durduruldu\n`);
      break outer;
    }
    const calls: LlmCall[] = [];
    const started = Date.now();
    const outcome = await interpretTurn(
      {
        modelVersion: interpreter.modelVersion,
        interpret: (request, options) =>
          interpreter.interpret(request, {
            ...options,
            onCall: (call) => {
              calls.push(call);
            },
          }),
      },
      {
        messages: [{ role: "user", kind: "text", text: query }],
        currentIntent: null,
        pendingQuestion: null,
        clarifyCount: 0,
        input: { kind: "text", text: query },
        guidance: true,
      },
    );
    const ms = Date.now() - started;
    addCalls(productAccount.get(config.id) as Account, calls);
    const raw = outcome.kind === "turn" && outcome.guidance ? outcome.guidance : [];
    const checked = validateGuidance(raw, { shownTitles: [] });
    const turn = outcome.kind === "turn" ? outcome.turn : null;
    const question =
      turn?.action === "clarify"
        ? turn.question
        : turn?.action === "search"
          ? (turn.suggestedQuestion?.question ?? null)
          : null;
    const shown = {
      message: turn?.message ?? "",
      guidance: checked.segments,
      question: question?.title ?? null,
    };

    // Yargic gecisi (ayri mantiksal cagri sinifi).
    const judgeCalls: LlmCall[] = [];
    let judged: unknown = null;
    try {
      const result = await judgeClient.generateJson(
        {
          systemInstruction: JUDGE_SYSTEM,
          input: JSON.stringify({ kullanici_sorgusu: query, asistan_cevabi: shown }),
          schema: JUDGE_SCHEMA,
          maxOutputTokens: 1200,
        },
        {
          onCall: (call) => {
            judgeCalls.push(call);
          },
        },
      );
      judged = result.value;
    } catch {
      judged = null;
    }
    addCalls(judgeAccount, judgeCalls);

    const row = {
      config: config.id,
      query,
      ms,
      action: turn?.action ?? null,
      source: outcome.kind === "turn" ? outcome.source : null,
      fallbackReason: outcome.kind === "turn" ? outcome.fallbackReason : null,
      shown,
      rawSegments: raw.length,
      rejected: checked.rejected,
      physicalRequests: calls.length,
      usage: calls.map((call) => call.usage),
      judge: judged,
      judgePhysicalRequests: judgeCalls.length,
    };
    rows.push(row);
    appendFileSync(join(outDir, "results.jsonl"), `${JSON.stringify(row)}\n`);
    process.stdout.write(
      `${config.id} | ${query}: ${row.action} seg=${checked.segments.length} ${ms}ms\n`,
    );
  }
}

// Ozet: ayar basina ortalama puan + muhasebe (ayri raporlanir).
const avg = (config: string, key: string): number | null => {
  const values = rows
    .filter((row) => row.config === config)
    .map((row) => (row.judge as Record<string, unknown> | null)?.[key])
    .filter((value): value is number => typeof value === "number");
  return values.length === 0
    ? null
    : Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(2));
};
const rate = (config: string, key: string): number | null => {
  const values = rows
    .filter((row) => row.config === config)
    .map((row) => (row.judge as Record<string, unknown> | null)?.[key])
    .filter((value): value is boolean => typeof value === "boolean");
  return values.length === 0
    ? null
    : Number((values.filter(Boolean).length / values.length).toFixed(2));
};
const money = (micros: number) => ({
  usd: Number((micros / 1e6).toFixed(5)),
  ...(fx > 0 ? { try: Number(((micros / 1e6) * fx).toFixed(4)) } : {}),
});
const summary = {
  judgeModel,
  note: "Puanlar ai_preliminary: yargic de bir yapay zekadir; insan dogrulamasi human-review.md ile yapilir.",
  configs: configs.map((c) => {
    const acc = productAccount.get(c.id) as Account;
    const ms = rows
      .filter((r) => r.config === c.id)
      .map((r) => r.ms as number)
      .sort((a, b) => a - b);
    return {
      config: c.id,
      scores: {
        technical_accuracy: avg(c.id, "technical_accuracy"),
        reasoning_depth: avg(c.id, "reasoning_depth"),
        purchase_decision_value: avg(c.id, "purchase_decision_value"),
        natural_turkish: avg(c.id, "natural_turkish"),
        genericness_1good_5generic: avg(c.id, "genericness"),
        unnecessary_clarification_rate: rate(c.id, "unnecessary_clarification"),
        mixed_address_rate: rate(c.id, "mixed_address"),
      },
      latencyMs: { p50: ms[Math.floor(ms.length / 2)] ?? null, max: ms.at(-1) ?? null },
      accounting: {
        logicalCalls: acc.logicalCalls,
        physicalRequests: acc.physicalRequests,
        inputTokens: acc.inputTokens,
        outputTokens: acc.outputTokens,
        thoughtTokens: acc.thoughtTokens,
        unpricedCalls: acc.unpriced,
        cost: money(acc.usdMicros),
        costPerLogicalCall: money(acc.logicalCalls ? acc.usdMicros / acc.logicalCalls : 0),
      },
    };
  }),
  judgeAccounting: {
    logicalCalls: judgeAccount.logicalCalls,
    physicalRequests: judgeAccount.physicalRequests,
    inputTokens: judgeAccount.inputTokens,
    outputTokens: judgeAccount.outputTokens,
    thoughtTokens: judgeAccount.thoughtTokens,
    unpricedCalls: judgeAccount.unpriced,
    cost: money(judgeAccount.usdMicros),
  },
  totalUsd: Number(totalUsd().toFixed(5)),
};
writeFileSync(join(outDir, "summary.json"), JSON.stringify(summary, null, 2));

// Insan dogrulama paketi: tum cevaplar, bos puan alanlari.
const human = rows
  .map((row, i) => {
    const shown = row.shown as { message: string; guidance: string[]; question: string | null };
    return [
      `## ${i + 1}. ${row.config} — "${row.query}"`,
      "",
      `Mesaj: ${shown.message}`,
      "",
      ...shown.guidance.map((g) => `> ${g}`),
      "",
      `Soru: ${shown.question ?? "(yok)"}`,
      "",
      "Insan puani (1-5): teknik dogruluk __ | muhakeme derinligi __ | karar katkisi __ | dogal Turkce __ | gereksiz soru e/h | hitap karisimi e/h",
      "Yanlis/abartili iddia notu: ",
      "",
    ].join("\n");
  })
  .join("\n");
writeFileSync(
  join(outDir, "human-review.md"),
  `# Insan dogrulama paketi (ai_preliminary puanlari results.jsonl icinde)\n\n${human}`,
);
process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
