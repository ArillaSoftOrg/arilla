/**
 * Composer (sonuc sonrasi ikinci cagri) benchmark'i, GERCEK katalog kanitiyla (karar 0308 ek 2).
 * GERCEK model cagirir (ucretli); DB'ye dokunmaz. Girdi: `kategori|id|baslik|marka|magaza|fiyat(kurus)|teklif` satirlari
 * (uretim katalogundan salt okunur cekilmis dosya) ve istege bagli Director rehberi JSONL'i (`earlier_guidance`).
 *
 * Ayni girdi + ayni sozlesme altinda birden cok model/dusunme ayari. Olculenler:
 *  - HAM cikti ile dogrulama SONRASI gorunum (yanlis ret: dusen gecerli iddia/parca),
 *  - yargic 1 (rubrik): teknik dogruluk, karar destegi, urune ozgu muhakeme, dogal Turkce, jeneriklik,
 *  - yargic 2 (DENETCI): kosulsuz kesin sonuc / kanitsiz urun iddiasi / yanlis ret adaylari (somut cumle listesi),
 *  - gecikme, mantiksal cagri, fiziksel istek, token ve USD maliyeti (ayri).
 * Tum puanlar `ai_preliminary`dir: yapay zeka yargici dogruluk KANITI degildir; insan dogrulama paketi yazilir.
 *
 *   CHAT_COMPOSER_BENCH_CONFIRM=yes CHAT_COMPOSER_BENCH_MAX_USD=1 \
 *   CHAT_COMPOSER_BENCH_CONFIGS=gemini-3.1-flash-lite:minimal,gemini-3.8-flash:low \
 *   node --env-file=<anahtar> --experimental-transform-types --no-warnings scripts/chat-composer-bench.ts \
 *     <cikti-klasoru> <yargic-modeli:dusunme> <katalog.txt> [director.jsonl]
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { EvidenceContext, ProductEvidence } from "../src/chat/advisor/evidence.ts";
import { chooseStrategy } from "../src/chat/advisor/strategy.ts";
import { advisorClaimsSchema, validateAdvisor } from "../src/chat/advisor/validate.ts";
import {
  ADVISOR_CLAIMS_INSTRUCTIONS,
  ADVISOR_MAX_OUTPUT_TOKENS,
  advisorRequestBody,
  GUIDE_ONLY_INSTRUCTIONS,
} from "../src/chat/analysis.ts";
import {
  COMPOSER_GUIDANCE_INSTRUCTIONS,
  parseGuidance,
  validateGuidance,
  withGuidance,
} from "../src/chat/guidance/guidance.ts";
import type { LlmCall } from "../src/llm/client.ts";
import { GeminiClient } from "../src/llm/gemini.ts";
import { findLlmPriceRule } from "../src/llm/pricing.ts";

if (process.env.CHAT_COMPOSER_BENCH_CONFIRM !== "yes") {
  process.stdout.write("reddedildi: CHAT_COMPOSER_BENCH_CONFIRM=yes gerekir\n");
  process.exit(2);
}
const apiKey = process.env.GEMINI_API_KEY?.trim();
const [outDir, judgeSpec, catalogFile, directorFile] = process.argv.slice(2);
if (!apiKey || !outDir || !judgeSpec || !catalogFile) {
  process.stdout.write(
    "kullanim: <klasor> <yargic-modeli:dusunme> <katalog.txt> [director.jsonl]\n",
  );
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });
const maxUsd = Number(process.env.CHAT_COMPOSER_BENCH_MAX_USD ?? "1");
const fx = Number(process.env.LLM_COST_TRY_PER_USD ?? "0");
const parseSpec = (spec: string) => {
  const [model, thinking] = spec.trim().split(":");
  return { id: spec.trim(), model: model as string, thinking: (thinking ?? "minimal") as never };
};
const configs = (
  process.env.CHAT_COMPOSER_BENCH_CONFIGS ?? "gemini-3.1-flash-lite:minimal,gemini-3.8-flash:low"
)
  .split(",")
  .map(parseSpec);
const judgeCfg = parseSpec(judgeSpec);

// --- Girdi: gercek katalog kanitlari ---
const byQuery = new Map<string, ProductEvidence[]>();
for (const line of readFileSync(catalogFile, "utf8").split("\n")) {
  const [label, id, title, brand, store, price, offers] = line.split("|");
  if (!label || !id || !title) continue;
  const list = byQuery.get(label) ?? [];
  list.push({
    id: `p${list.length + 1}`,
    productId: Number(id),
    slug: `x-${id}`,
    title: title.replace(/\s+/g, " ").trim(),
    brand: brand || null,
    store: store || null,
    priceTry: price ? Math.round(Number(price) / 100) : null,
    priceApprox: false,
    priceDate: null,
    offers: offers ? Number(offers) : null,
    specs: [],
    description: null,
    modelCode: null,
    configuration: {},
    flags: [],
  });
  byQuery.set(label, list);
}
const earlier = new Map<string, string[]>();
if (directorFile) {
  for (const line of readFileSync(directorFile, "utf8").split("\n").filter(Boolean)) {
    const row = JSON.parse(line) as { query: string; shown?: { guidance?: string[] } };
    earlier.set(row.query, row.shown?.guidance ?? []);
  }
}
// Ek senaryolar: 0 ürün (katalogda yok).
if (!byQuery.has("Kadın omuz çantası (0 ürün)")) byQuery.set("Kadın omuz çantası (0 ürün)", []);

// --- Muhasebe ---
function usdMicros(call: LlmCall): number | null {
  const rule = findLlmPriceRule(call.modelVersion, new Date());
  if (!rule || !call.usage) return null;
  const out = call.usage.outputTokens + call.usage.thoughtTokens;
  return Math.ceil(
    (call.usage.inputTokens * rule.inputUsdMicrosPerMTok + out * rule.outputUsdMicrosPerMTok) / 1e6,
  );
}
interface Account {
  logical: number;
  physical: number;
  input: number;
  output: number;
  thought: number;
  usd: number;
  unpriced: number;
}
const acc = (): Account => ({
  logical: 0,
  physical: 0,
  input: 0,
  output: 0,
  thought: 0,
  usd: 0,
  unpriced: 0,
});
function add(a: Account, calls: readonly LlmCall[]) {
  a.logical += 1;
  a.physical += calls.length;
  for (const c of calls) {
    a.input += c.usage?.inputTokens ?? 0;
    a.output += c.usage?.outputTokens ?? 0;
    a.thought += c.usage?.thoughtTokens ?? 0;
    const cost = usdMicros(c);
    if (cost === null) a.unpriced += 1;
    else a.usd += cost;
  }
}
const accounts = new Map<string, Account>(configs.map((c) => [c.id, acc()]));
const judgeAcc = acc();
const totalUsd = () => [...accounts.values(), judgeAcc].reduce((s, a) => s + a.usd, 0) / 1e6;
const money = (micros: number) => ({
  usd: Number((micros / 1e6).toFixed(5)),
  ...(fx > 0 ? { try: Number(((micros / 1e6) * fx).toFixed(4)) } : {}),
});

// --- Yargiclar ---
const RUBRIC_SCHEMA = {
  type: "object",
  properties: {
    technical_accuracy: { type: "integer" },
    decision_support: { type: "integer" },
    product_specific_reasoning: { type: "integer" },
    natural_turkish: { type: "integer" },
    genericness: { type: "integer" },
    verdict: { type: "string" },
  },
  required: [
    "technical_accuracy",
    "decision_support",
    "product_specific_reasoning",
    "natural_turkish",
    "genericness",
    "verdict",
  ],
};
const AUDIT_SCHEMA = {
  type: "object",
  properties: {
    unconditioned_conclusions: { type: "array", items: { type: "string" } },
    product_claims_without_evidence: { type: "array", items: { type: "string" } },
    technically_wrong: { type: "array", items: { type: "string" } },
    possibly_wrongly_rejected: { type: "array", items: { type: "string" } },
  },
  required: [
    "unconditioned_conclusions",
    "product_claims_without_evidence",
    "technically_wrong",
    "possibly_wrongly_rejected",
  ],
};
const RUBRIC_SYSTEM = [
  "Sen bir alisveris danismani cevabinin titiz degerlendiricisisin. Girdi: kullanici sorgusu, asistana verilen GERCEK katalog kanitlari (products: baslik, marka, magaza, fiyat), onceki turda kullaniciya zaten verilen rehber (earlier_guidance) ve asistanin kullaniciya gosterilen cevabi.",
  "Puanlar 1-5 tam sayi (5 en iyi); genericness: 1 = somut ve ayirt edici, 5 = her urune uyan yuzeysel. technical_accuracy: yazilan her teknik iddia gercekte dogru mu, kosulsuz ya da asiri genelleme var mi (emin degilsen dusur). decision_support: kullanici bu cevapla daha iyi karar verir mi. product_specific_reasoning: urun degerlendirmesi katalog kanitina baglanip somut mu (urun yoksa ya da az ise rehber ne kadar yararli). natural_turkish: dogal, tutarli (sen/siz karismamali).",
  "Yalniz JSON dondur.",
].join("\n");
const AUDIT_SYSTEM = [
  "Sen KARSIT bir denetcisin: gorevin cevaptaki hatalari bulmak, onaylamak degil. Girdi: sorgu, katalog kanitlari ve asistanin gosterilen cevabi; ayrica sistemin DUSURDUGU ham parcalar (dropped).",
  "unconditioned_conclusions: kosul/etken belirtmeden kesin sonuc, carpan, esik ya da 'su kadar yeter' tipi cikarim yapan cumleler (nominal bir degerden dogrudan sonuc cikarma dahil). product_claims_without_evidence: belirli bir urun hakkinda katalog kanitinda olmayan ozellik/performans/kalite iddiasi. technically_wrong: gercekte yanlis ya da yaniltici teknik cumleler. possibly_wrongly_rejected: dropped icinde aslinda DOGRU ve FAYDALI olan parcalar (yanlis ret).",
  "Her listeye yalniz gercekten buldugun cumleyi AYNEN yaz; yoksa bos liste dondur. Yalniz JSON dondur.",
].join("\n");

const judge = new GeminiClient(apiKey, {
  model: judgeCfg.model,
  thinkingLevel: judgeCfg.thinking,
  timeoutMs: 60_000,
});
async function judgeCall(system: string, input: unknown, schema: Record<string, unknown>) {
  const calls: LlmCall[] = [];
  try {
    const r = await judge.generateJson(
      { systemInstruction: system, input: JSON.stringify(input), schema, maxOutputTokens: 1500 },
      { onCall: (c) => void calls.push(c) },
    );
    add(judgeAcc, calls);
    return r.value as Record<string, unknown>;
  } catch {
    add(judgeAcc, calls);
    return null;
  }
}

writeFileSync(join(outDir, "results.jsonl"), "");
const rows: Record<string, unknown>[] = [];
outer: for (const config of configs) {
  const client = new GeminiClient(apiKey, {
    model: config.model,
    thinkingLevel: config.thinking,
    timeoutMs: 60_000,
    maxAttempts: 1,
  });
  for (const [label, items] of byQuery) {
    if (totalUsd() > maxUsd) {
      process.stdout.write(`USD tavani asildi (${maxUsd}); durduruldu\n`);
      break outer;
    }
    const query = label.replace(/ \(0 ürün\)$/, "");
    const context: EvidenceContext = {
      items,
      tier: "title_only",
      shown: {
        count: items.length,
        minPriceTry: Math.min(...items.map((i) => i.priceTry ?? Number.POSITIVE_INFINITY)) || null,
        maxPriceTry: Math.max(...items.map((i) => i.priceTry ?? 0)) || null,
      },
    };
    const strategy = chooseStrategy({
      query,
      items: items as never,
      tier: "title_only",
      freeText: true,
    });
    const prior = earlier.get(query) ?? [];
    const guideOnly = strategy.mode === "guide";
    const calls: LlmCall[] = [];
    const started = Date.now();
    let value: unknown = null;
    let error: string | null = null;
    try {
      const result = await client.generateJson(
        {
          systemInstruction: guideOnly
            ? GUIDE_ONLY_INSTRUCTIONS
            : `${COMPOSER_GUIDANCE_INSTRUCTIONS}\n${ADVISOR_CLAIMS_INSTRUCTIONS}`,
          input: advisorRequestBody(query, context, strategy, prior),
          schema: guideOnly
            ? withGuidance({ type: "object", properties: {}, required: [] })
            : withGuidance(advisorClaimsSchema(strategy.maxPicks, context)),
          maxOutputTokens: ADVISOR_MAX_OUTPUT_TOKENS,
        },
        { onCall: (c) => void calls.push(c) },
      );
      value = result.value;
    } catch (e) {
      error = e instanceof Error ? `${e.name}:${(e as { code?: string }).code ?? ""}` : "error";
    }
    const ms = Date.now() - started;
    add(accounts.get(config.id) as Account, calls);
    const verdict = value
      ? validateAdvisor(value, context, {
          maxPicks: strategy.maxPicks,
          query,
          earlierGuidance: prior,
        })
      : null;
    const rawGuidance = validateGuidance(parseGuidance(value), {
      shownTitles: items.map((i) => i.title),
      query,
    });
    const shown = verdict?.view ?? null;
    const shownText = {
      summary: shown?.summary ?? null,
      picks: (shown?.picks ?? []).map((p) => ({
        item: p.title,
        label: p.label,
        reason: p.reason,
        caveat: p.caveat,
      })),
      notes: shown?.notes ?? [],
      advice: shown?.advice ?? null,
      guidance: shown?.guidance ?? [],
    };
    const evidenceView = items.map((i) => ({
      id: i.id,
      title: i.title,
      brand: i.brand,
      store: i.store,
      price_try: i.priceTry,
    }));
    let rubric: Record<string, unknown> | null = null;
    let audit: Record<string, unknown> | null = null;
    if (verdict?.view) {
      const ctx = {
        sorgu: query,
        products: evidenceView,
        earlier_guidance: prior,
        gosterilen_cevap: shownText,
      };
      rubric = await judgeCall(RUBRIC_SYSTEM, ctx, RUBRIC_SCHEMA);
      audit = await judgeCall(
        AUDIT_SYSTEM,
        { ...ctx, dropped: rawGuidance.dropped, rejected_reasons: verdict.rejected },
        AUDIT_SCHEMA,
      );
    }
    const row = {
      config: config.id,
      query: label,
      strategy: strategy.reason,
      ms,
      overProdTimeout: ms > 20_000,
      error,
      shown: shownText,
      rejected: verdict?.rejected ?? [],
      rawGuidanceSegments: parseGuidance(value).length,
      dropped: rawGuidance.dropped,
      physicalRequests: calls.length,
      usage: calls.map((c) => c.usage),
      rubric,
      audit,
      earlierGuidance: prior,
    };
    rows.push(row);
    appendFileSync(join(outDir, "results.jsonl"), `${JSON.stringify(row)}\n`);
    process.stdout.write(
      `${config.id} | ${label}: ${strategy.reason} picks=${shownText.picks.length} guid=${shownText.guidance.length} rej=${row.rejected.length} ${ms}ms${error ? ` ERR ${error}` : ""}\n`,
    );
  }
}

const avg = (cfg: string, key: string) => {
  const v = rows
    .filter((r) => r.config === cfg)
    .map((r) => (r.rubric as Record<string, unknown> | null)?.[key])
    .filter((x): x is number => typeof x === "number");
  return v.length ? Number((v.reduce((a, b) => a + b, 0) / v.length).toFixed(2)) : null;
};
const count = (cfg: string, key: string) =>
  rows
    .filter((r) => r.config === cfg)
    .reduce((n, r) => n + ((r.audit as Record<string, unknown[]> | null)?.[key] ?? []).length, 0);
const summary = {
  note: "Tum puanlar ai_preliminary: yapay zeka yargici/denetcisi dogruluk kaniti degildir; insan onayi YOKTUR (human-review.md).",
  judge: judgeCfg.id,
  configs: configs.map((c) => {
    const a = accounts.get(c.id) as Account;
    const ms = rows
      .filter((r) => r.config === c.id)
      .map((r) => r.ms as number)
      .sort((x, y) => x - y);
    const mine = rows.filter((r) => r.config === c.id);
    return {
      config: c.id,
      scenarios: mine.length,
      scores: {
        technical_accuracy: avg(c.id, "technical_accuracy"),
        decision_support: avg(c.id, "decision_support"),
        product_specific_reasoning: avg(c.id, "product_specific_reasoning"),
        natural_turkish: avg(c.id, "natural_turkish"),
        genericness_1good_5generic: avg(c.id, "genericness"),
      },
      audit_counts: {
        unconditioned_conclusions: count(c.id, "unconditioned_conclusions"),
        product_claims_without_evidence: count(c.id, "product_claims_without_evidence"),
        technically_wrong: count(c.id, "technically_wrong"),
        possibly_wrongly_rejected: count(c.id, "possibly_wrongly_rejected"),
      },
      rejected_total: mine.reduce((n, r) => n + (r.rejected as unknown[]).length, 0),
      empty_or_error: mine.filter(
        (r) =>
          (r.shown as { guidance: unknown[]; picks: unknown[] }).guidance.length === 0 &&
          (r.shown as { picks: unknown[] }).picks.length === 0,
      ).length,
      over_prod_timeout_20s: mine.filter((r) => r.overProdTimeout).length,
      latencyMs: { p50: ms[Math.floor(ms.length / 2)] ?? null, max: ms.at(-1) ?? null },
      accounting: {
        logicalCalls: a.logical,
        physicalRequests: a.physical,
        inputTokens: a.input,
        outputTokens: a.output,
        thoughtTokens: a.thought,
        unpricedCalls: a.unpriced,
        cost: money(a.usd),
        perLogicalCall: money(a.logical ? a.usd / a.logical : 0),
      },
    };
  }),
  judgeAccounting: {
    logicalCalls: judgeAcc.logical,
    physicalRequests: judgeAcc.physical,
    inputTokens: judgeAcc.input,
    outputTokens: judgeAcc.output,
    thoughtTokens: judgeAcc.thought,
    unpricedCalls: judgeAcc.unpriced,
    cost: money(judgeAcc.usd),
  },
  totalUsd: Number(totalUsd().toFixed(5)),
};
writeFileSync(join(outDir, "summary.json"), JSON.stringify(summary, null, 2));
const human = rows
  .map((r, i) => {
    const s = r.shown as {
      summary: string | null;
      picks: { item: string; label: string; reason: string }[];
      notes: string[];
      advice: string | null;
      guidance: string[];
    };
    return [
      `## ${i + 1}. ${r.config} — ${r.query} (${r.strategy})`,
      "",
      ...s.guidance.map((g) => `> Genel: ${g}`),
      s.summary ? `Ozet: ${s.summary}` : "",
      ...s.picks.map((p) => `- [${p.label}] ${p.item}: ${p.reason}`),
      ...s.notes.map((n) => `Not: ${n}`),
      s.advice ? `Tavsiye: ${s.advice}` : "",
      "",
      "INSAN ONAYI YOK. Puan (1-5): teknik dogruluk __ | karar destegi __ | urune ozgu muhakeme __ | dogal Turkce __ | yanlis ret var mi e/h",
      "Yanlis/abartili/kanitsiz iddia notu: ",
      "",
    ].join("\n");
  })
  .join("\n");
writeFileSync(
  join(outDir, "human-review.md"),
  `# Insan dogrulama paketi (ai_preliminary puanlari results.jsonl icinde; insan onayi YOK)\n\n${human}`,
);
process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
