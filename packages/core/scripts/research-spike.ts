/**
 * Araştırma motorunun yerel denemesi (karar 0273, Faz 0). Veritabanına dokunmaz; üretime çağrı yapmaz.
 *
 *   GEMINI_API_KEY=… [PERPLEXITY_API_KEY=…|LINKUP_API_KEY=…] \
 *   pnpm --filter @arilla/core exec tsx scripts/research-spike.ts \
 *     --provider perplexity|linkup|fixed --queries <json> --out <klasör> [--only id1,id2] [--writer model]
 *
 * Anahtarlar yalnız ortamdan okunur ve hiçbir yere yazılmaz. Harcama `<out>/spend.json` ile günlük
 * 5 USD tavanına bağlıdır. Çıktı: sorgu başına JSON ve `summary.md`.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { getLlmClient } from "../src/llm/gemini.ts";
import { memoryLedger } from "../src/research/budget.ts";
import { judgeSentences, runResearch } from "../src/research/engine.ts";
import { createPageReader } from "../src/research/page.ts";
import {
  fixedUrlProvider,
  linkupProvider,
  perplexityProvider,
  type SearchProvider,
} from "../src/research/providers.ts";
import type { Claim, ReportSentence, ResearchDepth, ResearchEvent } from "../src/research/types.ts";

const { values } = parseArgs({
  options: {
    provider: { type: "string", default: "fixed" },
    queries: { type: "string" },
    out: { type: "string" },
    only: { type: "string" },
    writer: { type: "string", default: "gemini-3.8-flash" },
    reader: { type: "string", default: "gemini-3.5-flash-lite" },
  },
});
if (!values.queries || !values.out) throw new Error("--queries ve --out zorunlu");
// pnpm filtreli çalıştırma paket klasöründe başlar; göreli yollar çağrıldığı yerden çözülür.
const base = process.env.INIT_CWD ?? process.cwd();
const out = resolve(base, values.out);
mkdirSync(out, { recursive: true });

interface Item {
  id: string;
  category: string;
  question: string;
  depth: ResearchDepth;
  urls?: string[];
}
const items = (JSON.parse(readFileSync(resolve(base, values.queries), "utf-8")) as Item[]).filter(
  (i) => !values.only || values.only.split(",").includes(i.id),
);

function provider(item: Item): SearchProvider {
  if (values.provider === "fixed") return fixedUrlProvider(item.urls ?? []);
  const name = values.provider === "linkup" ? "LINKUP_API_KEY" : "PERPLEXITY_API_KEY";
  const key = process.env[name]?.trim();
  if (!key) throw new Error(`${name} tanımlı değil`);
  return values.provider === "linkup" ? linkupProvider(key) : perplexityProvider(key);
}

const spendFile = resolve(out, "spend.json");
let spent = { day: "", spent: 0 };
try {
  spent = JSON.parse(readFileSync(spendFile, "utf-8"));
} catch {}
const ledger = memoryLedger(spent, undefined, undefined, (state) =>
  writeFileSync(spendFile, JSON.stringify(state)),
);

const writer = getLlmClient(process.env, {
  model: values.writer,
  thinkingLevel: "low",
  timeoutMs: 25_000,
  maxAttempts: 2,
});
const reader = getLlmClient(process.env, {
  model: values.reader,
  timeoutMs: 15_000,
  maxAttempts: 2,
});
const readPage = createPageReader();

/** Hakem kalibrasyonu: kabul edilen cümlelerin kasıtlı bozulmuş hâlleri reddedilmeli. */
async function calibrate(sentences: ReportSentence[], claims: Claim[]) {
  const byId = new Map(claims.map((c) => [c.id, c]));
  const broken = sentences.flatMap((s) => {
    const changed = s.text.replace(/\d+/, (n) => String(Number(n) * 3 + 1));
    const claimsOfOthers = claims.filter((c) => !s.claimIds.includes(c.id)).slice(-1);
    return [
      ...(changed !== s.text ? [{ ...s, text: changed }] : []),
      ...(claimsOfOthers.length ? [{ ...s, claimIds: claimsOfOthers.map((c) => c.id) }] : []),
      { ...s, text: `${s.text} Ayrıca on yıl garanti sunuyor.` },
    ];
  });
  if (broken.length === 0) return null;
  const sample = broken.slice(0, 12);
  const passed = await judgeSentences(sample, byId, async (request) => {
    const res = await reader.generateJson(request);
    return res.value as Record<string, unknown>;
  });
  return { seeded: sample.length, caught: sample.length - passed.size };
}

const rows: string[] = [];
for (const item of items) {
  const events: ResearchEvent[] = [];
  const result = await runResearch(
    { question: item.question, depth: item.depth },
    { writer, reader, search: provider(item), readPage, ledger, onEvent: (e) => events.push(e) },
  );
  if (result.status === "skipped") {
    rows.push(`| ${item.id} | atlandı: ${result.reason} | | | | | | |`);
    console.log(item.id, "skipped", result.reason);
    continue;
  }
  const s = result.stats;
  let calibration = null;
  if (result.status === "ok") {
    const kept = [...result.report.verdict, ...result.report.sections.flatMap((x) => x.sentences)];
    calibration = await calibrate(kept, result.claims).catch(() => null);
  }
  writeFileSync(
    resolve(out, `${item.id}.json`),
    JSON.stringify({ item, events, calibration, ...result }, null, 2),
  );
  const dropped = Object.values(s.droppedSentences).reduce((a, b) => a + b, 0);
  const kept =
    result.status === "ok"
      ? result.report.verdict.length +
        result.report.sections.reduce((a, x) => a + x.sentences.length, 0)
      : 0;
  const rejected = Object.values(s.rejectedClaims).reduce((a, b) => a + (b ?? 0), 0);
  rows.push(
    `| ${item.id} | ${result.status === "ok" ? "tamam" : result.reason} | ${(s.durationMs / 1000).toFixed(1)} | ${(s.usdMicros / 1e6).toFixed(4)}${s.unpricedCalls ? "+?" : ""} | ${s.sourcesRead}+${s.sourcesFromSnippet} | ${s.claims}/${rejected} | ${kept}/${dropped} | ${calibration ? `${calibration.caught}/${calibration.seeded}` : "-"} |`,
  );
  console.log(rows.at(-1));
}
writeFileSync(
  resolve(out, "summary.md"),
  [
    `# Araştırma denemesi (${values.provider}, writer ${values.writer}, reader ${values.reader})`,
    "",
    "| id | sonuç | sn | USD | kaynak (sayfa+parça) | bilgi (kabul/ret) | cümle (kalan/atılan) | hakem yakaladı |",
    "|---|---|---|---|---|---|---|---|",
    ...rows,
    "",
    `Bugünkü toplam harcama: ${(ledger.spentToday() / 1e6).toFixed(4)} USD`,
  ].join("\n"),
);
