/**
 * Yonlendirici karar olcumu (karar 0310): GERCEK model (ucretli, kucuk). DB yok.
 * CHAT_ROUTER_BENCH_CONFIRM=yes node --env-file=.env --experimental-transform-types scripts/chat-router-bench.ts <cikti.jsonl>
 */
import { appendFileSync, writeFileSync } from "node:fs";
import type { LlmCall } from "../src/llm/client.ts";
import { GeminiClient } from "../src/llm/gemini.ts";
import { llmCallCostMicros } from "../src/llm/pricing.ts";
import { directResearch } from "../src/research/director.ts";
import type { ResearchContext } from "../src/research/types.ts";

if (process.env.CHAT_ROUTER_BENCH_CONFIRM !== "yes") process.exit(2);
const out = process.argv[2] as string;
writeFileSync(out, "");
const client = new GeminiClient(process.env.GEMINI_API_KEY as string, {
  model: "gemini-3.8-flash",
  thinkingLevel: "low",
  timeoutMs: 25_000,
  maxAttempts: 1,
});
const shown = [
  "Xiaomi Robot Vacuum S10 Akıllı Robot Süpürge — 14890 TL (Hepsiburada)",
  "Xiaomi Robot Vacuum S10+ Robot Süpürge Beyaz — 21399 TL (Hepsiburada)",
  "Akıllı Robot Süpürge Wi-Fi Bağlantı Vacuum S10T 8000PA Yüksek Çekim Gücü — 23989 TL (Hepsiburada)",
];
const base = (text: string, extra: Partial<ResearchContext> = {}): [string, ResearchContext] => [
  text,
  {
    messages: [
      { role: "user", text: "Robot süpürge alırken Pa değeri tek başına yeterli mi?" },
      { role: "assistant", text: "Pa tek başına yeterli değil; navigasyon ve fırça da önemli." },
    ],
    known: {
      category: "robot süpürge",
      brands: [],
      budgetMin: null,
      budgetMax: null,
      requirements: [],
    },
    shown,
    asked: 0,
    ...extra,
  },
];
const cases: [string, ResearchContext][] = [
  base("Listedeki Xiaomi S10 ile S10+ arasındaki fark ne, hangisi bana göre?"),
  base("Bütçem en fazla 15.000 TL, geniş olmayan bir daire için ne önerirsin?"),
  base("Daha ucuz bir alternatif var mı?"),
  base("İlk önerdiğin ürün neden bu kadar pahalı?"),
  base("Xiaomi S10 için bağımsız testler ve kullanıcı yorumları ne diyor? Gerçek hayatta nasıl?"),
  base("Bu ürünlerden hangisi en sessiz çalışıyor?"),
  base("Lidar ile kamera navigasyonu arasındaki fark nedir?"),
  base("Bu yıl çıkan en yeni modeller hangileri, güncel incelemelere göre en iyisi hangisi?"),
];
for (const [text, context] of cases) {
  const calls: LlmCall[] = [];
  const started = Date.now();
  let row: Record<string, unknown>;
  try {
    const d = await directResearch({ question: text, context }, async (request) => {
      const r = await client.generateJson(request, { onCall: (c) => void calls.push(c) });
      return r.value as Record<string, unknown>;
    });
    row = {
      text,
      action: d.action,
      depth: d.depth,
      reuse: d.reuse,
      discover: d.discover,
      clarify: d.clarify,
      reason: d.reason,
      reply: d.reply,
      budget: d.constraints.budgetMax,
    };
  } catch (e) {
    row = { text, error: (e as Error).name };
  }
  row.ms = Date.now() - started;
  row.tokens = calls.reduce((n, c) => n + (c.usage?.totalTokens ?? 0), 0);
  row.costMicros = calls.reduce((n, c) => n + llmCallCostMicros(c), 0);
  appendFileSync(out, `${JSON.stringify(row)}\n`);
  process.stdout.write(
    `${row.action ?? row.error} depth=${row.depth} ${row.ms}ms | ${text.slice(0, 60)}\n`,
  );
}
