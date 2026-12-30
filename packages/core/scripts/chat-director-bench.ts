/**
 * Director karar olcumu (karar 0312): URETIM yorumlayici modeli, GERCEK cagri (ucretli, kucuk). DB yok.
 * Her senaryo: tek yorumlayici cagrisi (moves + guidance); beklenen `research` karari ile karsilastirilir.
 * Tavan: senaryo sayisi sabit (<= 40 cagri). Etiketler `ai_preliminary` (insan dogrulamasi ayri pakette).
 * CHAT_DIRECTOR_BENCH_CONFIRM=yes node --env-file=.env --experimental-transform-types scripts/chat-director-bench.ts <cikti.jsonl>
 */
import { appendFileSync, writeFileSync } from "node:fs";
import { CHAT_CLIENT_OPTIONS } from "../src/chat/config.ts";
import type { SearchIntent } from "../src/chat/contract.ts";
import { researchMove, validateMoves, wantsEvaluation } from "../src/chat/director/moves.ts";
import {
  GeminiChatInterpreter,
  type InterpretRequest,
  interpretTurn,
} from "../src/chat/interpreter.ts";
import { getLlmClient } from "../src/llm/gemini.ts";
import { llmCallCostMicros } from "../src/llm/pricing.ts";

if (process.env.CHAT_DIRECTOR_BENCH_CONFIRM !== "yes") process.exit(2);
const out = process.argv[2] as string;
writeFileSync(out, "");
const interpreter = new GeminiChatInterpreter(
  getLlmClient(process.env, { ...CHAT_CLIENT_OPTIONS, maxAttempts: 1, timeoutMs: 25_000 }),
);

const shown = [
  "Xiaomi Robot Vacuum S10 Akıllı Robot Süpürge — 14890 TL (Hepsiburada)",
  "Xiaomi Robot Vacuum S10+ Robot Süpürge Beyaz — 21399 TL (Hepsiburada)",
  "Akıllı Robot Süpürge Wi-Fi Bağlantı Vacuum S10T 8000PA Yüksek Çekim Gücü — 23989 TL (Hepsiburada)",
];
const intent: SearchIntent = {
  query: "robot süpürge",
  category: null,
  brand: null,
  excludeBrands: [],
  colors: [],
  size: null,
  priceMin: null,
  priceMax: null,
  attributes: {},
  sort: null,
};
const history = [
  { role: "user" as const, kind: "text" as const, text: "robot süpürge" },
  {
    role: "assistant" as const,
    kind: "search" as const,
    text: "Robot süpürgeleri aşağıda listeledim.",
  },
];

interface Scenario {
  name: string;
  text: string;
  withHistory: boolean;
  /** Beklenen: araştırma başlar mı (null: ölçüt yok). */
  research: boolean | null;
  /** Karar 0348: beklenen odak ve danışman hamlesi (yoksa ölçüt yok). */
  focus?: "alternatives" | "compare" | "evidence";
  evaluate?: boolean;
}
const scenarios: Scenario[] = [
  { name: "ilk-genel", text: "powerbank", withHistory: false, research: false },
  {
    name: "butce",
    text: "Bütçem en fazla 15.000 TL, geniş olmayan bir daire için ne önerirsin?",
    withHistory: true,
    research: false,
    evaluate: true,
  },
  {
    name: "daha-ucuz",
    text: "Daha ucuz bir alternatif var mı?",
    withHistory: true,
    research: false,
  },
  {
    name: "onceki-urun",
    text: "İlk önerdiğin ürün neden bu kadar pahalı?",
    withHistory: true,
    research: false,
  },
  {
    name: "katalog-karsilastirma",
    text: "Listedeki Xiaomi S10 ile S10+ arasındaki fark ne, hangisi bana göre?",
    withHistory: true,
    research: null,
  },
  {
    name: "genel-teknik",
    text: "Lidar ile kamera navigasyonu arasındaki fark nedir?",
    withHistory: true,
    research: false,
  },
  {
    name: "konu-degisimi",
    text: "Şimdi powerbank bakıyorum, telefonum için günlük kullanım",
    withHistory: true,
    research: false,
  },
  {
    name: "harici-arastirma",
    text: "Xiaomi S10 için bağımsız testler ve kullanıcı yorumları ne diyor?",
    withHistory: true,
    research: true,
  },
  {
    name: "guncel-inceleme",
    text: "Bu yıl çıkan en yeni modeller hangileri, güncel incelemelere göre en iyisi hangisi?",
    withHistory: true,
    research: true,
  },
  {
    name: "sessiz",
    text: "Bu ürünlerden hangisi en sessiz çalışıyor?",
    withHistory: true,
    research: null,
  },
  { name: "ilk-net-urun", text: "Xiaomi S10 robot süpürge", withHistory: false, research: false },
  { name: "selam", text: "Teşekkürler, bakıp döneceğim", withHistory: true, research: false },
  // Karar 0348: örnek ürünün benzerleri; sözcük kalıbı değil niyet ölçülür.
  ...(
    [
      ["Nike Court Vision gibi bir ayakkabı modeli arıyorum", "alternatives"],
      ["Adidas Samba alternatifi ayakkabılar", "alternatives"],
      ["Dior Sauvage benzeri parfümler", "alternatives"],
      [
        "Stanley Quencher'ı çok sevdim ama herkeste var, aynı havada başka ne alabilirim?",
        "alternatives",
      ],
      ["Dyson Airwrap'ın yaptığı işi yapan başka cihaz öner", "alternatives"],
      ["Le Creuset döküm tencerenin yerini tutacak bir şey lazım", "alternatives"],
      ["Sony WH-1000XM5 mi Bose QuietComfort Ultra mı?", "compare"],
      ["iPhone 15 ile Galaxy S24 arasında kaldım", "compare"],
      ["Philips Airfryer XXL kullananlar memnun mu?", "evidence"],
    ] as const
  ).map(([text, focus], i) => ({
    name: `arastir-${i + 1}`,
    text,
    withHistory: false,
    research: true,
    focus,
  })),
  ...[
    "Nike Court Vision",
    "Dior Sauvage 100 ml",
    "Adidas Samba beyaz 42 numara",
    "2000 TL altı koşu ayakkabısı",
    "odunsu erkek parfümü",
    "siyah deri ceket",
    "iPhone 15 kılıfı",
    "Nike spor ayakkabı modelleri",
  ].map((text, i) => ({
    name: `yalin-${i + 1}`,
    text,
    withHistory: false,
    research: false,
    evaluate: false,
  })),
  // İkincisinde soru da sorulabilir; değerlendirme ölçütü yalnız birincide.
  ...[
    "Ofiste günde 8 saat oturuyorum, belim ağrıyor, nasıl bir sandalye almalıyım?",
    "Annem için kullanımı kolay bir telefon önerir misin?",
  ].map((text, i) => ({
    name: `secim-${i + 1}`,
    text,
    withHistory: false,
    research: false,
    ...(i === 0 ? { evaluate: true } : {}),
  })),
  {
    name: "secim-listeden",
    text: "Bunlardan hangisini almalıyım, evde kedi var",
    withHistory: true,
    research: null,
  },
];

let hits = 0;
let scored = 0;
async function measure(sc: Scenario): Promise<void> {
  const request: InterpretRequest = {
    messages: [...(sc.withHistory ? history : []), { role: "user", kind: "text", text: sc.text }],
    currentIntent: sc.withHistory ? intent : null,
    pendingQuestion: null,
    clarifyCount: 0,
    ...(process.env.BENCH_OPENING === "on" ? { opening: true } : {}),
    input: { kind: "text", text: sc.text },
    guidance: true,
    director: { shown: sc.withHistory ? shown : [], researchAvailable: true },
  };
  const started = Date.now();
  const outcome = await interpretTurn(interpreter, request);
  const ms = Date.now() - started;
  const row: Record<string, unknown> = { name: sc.name, text: sc.text, ms };
  if (outcome.kind === "turn") {
    const verdict = validateMoves(outcome.moves ?? [], {
      researchAvailable: true,
      action: outcome.turn.action === "answer" ? "answer" : outcome.turn.action,
      shownCount: request.director?.shown.length ?? 0,
      factsProvided: false,
    });
    const rm = researchMove(verdict.moves);
    const research = rm !== null;
    if (sc.research !== null) {
      scored += 1;
      if (research === sc.research) hits += 1;
    }
    const evaluate = wantsEvaluation(verdict.moves);
    if (sc.focus) {
      scored += 1;
      if (rm?.focus === sc.focus) hits += 1;
    }
    if (sc.evaluate !== undefined) {
      scored += 1;
      if (evaluate === sc.evaluate) hits += 1;
    }
    Object.assign(row, {
      source: outcome.source,
      fallbackReason: outcome.fallbackReason,
      action: outcome.turn.action,
      message: outcome.turn.message,
      moves: verdict.moves.map((m) => [m.move, m.depth, m.focus].filter(Boolean).join(":")),
      dropped: verdict.dropped,
      reason: rm?.reason ?? verdict.moves[0]?.reason ?? null,
      researchQuestion: rm?.question ?? null,
      plan: rm?.focus
        ? { reference: rm.reference, models: rm.models, criteria: rm.criteria, queries: rm.queries }
        : null,
      guidanceParts: outcome.guidance?.length ?? 0,
      guidance: outcome.guidance?.map((g) => `${g.kind}: ${g.text}`) ?? [],
      expectedResearch: sc.research,
      research,
    });
    row.tokens = outcome.calls.reduce((n, c) => n + (c.usage?.totalTokens ?? 0), 0);
    row.costMicros = outcome.calls.reduce((n, c) => n + llmCallCostMicros(c), 0);
    row.physicalCalls = outcome.calls.length;
  } else {
    row.error = outcome.code;
  }
  appendFileSync(out, `${JSON.stringify(row)}\n`);
  process.stdout.write(
    `${sc.name.padEnd(22)} action=${row.action ?? row.error} moves=${JSON.stringify(row.moves)} research=${row.research} (beklenen ${sc.research}) ${ms}ms\n`,
  );
}
// Altı koşut çağrı: ölçüm bir dakikanın altında biter, sağlayıcı sınırı zorlanmaz.
const waiting = [...scenarios];
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let sc = waiting.shift(); sc; sc = waiting.shift()) await measure(sc);
  }),
);
process.stdout.write(`karar uyumu: ${hits}/${scored}\n`);
