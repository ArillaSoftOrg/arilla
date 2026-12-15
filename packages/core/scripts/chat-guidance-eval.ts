/**
 * Gercek Gemini ile rehber degerlendirmesi (karar 0308). Veritabanina DOKUNMAZ; yalniz niyet cagrisi.
 * Ham model ciktisini, dogrulayici sonucunu, belirteci, gecikmeyi ve maliyeti JSONL olarak yazar.
 *
 *   CHAT_GUIDANCE_EVAL_CONFIRM=yes CHAT_GUIDANCE_EVAL_MAX_USD=0.05 \
 *   node --env-file=<GEMINI_API_KEY iceren dosya> --experimental-transform-types --no-warnings \
 *     scripts/chat-guidance-eval.ts out.jsonl "powerbank" "televizyon" ...
 *
 * Harcama guvenligi: onay degiskeni yok ya da tavan asilirsa DURUR. Varsayilan tavan 0,05 USD.
 */
import { appendFileSync, writeFileSync } from "node:fs";
import { validateGuidance } from "../src/chat/guidance/guidance.ts";
import { GeminiChatInterpreter, interpretTurn } from "../src/chat/interpreter.ts";
import type { LlmCall } from "../src/llm/client.ts";
import { getLlmClient } from "../src/llm/gemini.ts";
import { llmCallCostMicros } from "../src/llm/pricing.ts";

if (process.env.CHAT_GUIDANCE_EVAL_CONFIRM !== "yes") {
  process.stdout.write("reddedildi: CHAT_GUIDANCE_EVAL_CONFIRM=yes gerekir\n");
  process.exit(2);
}
const maxUsd = Number(process.env.CHAT_GUIDANCE_EVAL_MAX_USD ?? "0.05");
const [out, ...queries] = process.argv.slice(2);
if (!out || queries.length === 0) {
  process.stdout.write("kullanim: <cikti.jsonl> <sorgu>...\n");
  process.exit(2);
}
const variant = process.env.CHAT_GUIDANCE_EVAL_GUIDANCE !== "off";
writeFileSync(out, "");
const client = getLlmClient(process.env);
const interpreter = new GeminiChatInterpreter(client);
let spentMicros = 0;
for (const query of queries) {
  if (spentMicros / 1e6 > maxUsd) {
    process.stdout.write(`tavan asildi (${maxUsd} USD); durduruldu\n`);
    break;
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
      ...(variant ? { guidance: true } : {}),
    },
  );
  const cost = calls.reduce((sum, call) => sum + llmCallCostMicros(call), 0);
  spentMicros += cost;
  const raw = outcome.kind === "turn" && outcome.guidance ? outcome.guidance : [];
  const checked = validateGuidance(raw, { shownTitles: [] });
  const row = {
    query,
    ms: Date.now() - started,
    kind: outcome.kind,
    source: outcome.kind === "turn" ? outcome.source : null,
    fallbackReason: outcome.kind === "turn" ? outcome.fallbackReason : null,
    action: outcome.kind === "turn" ? outcome.turn.action : null,
    message: outcome.kind === "turn" ? outcome.turn.message : null,
    question:
      outcome.kind === "turn" && outcome.turn.action === "clarify" ? outcome.turn.question : null,
    guidanceRaw: raw,
    guidanceShown: checked.segments,
    guidanceRejected: checked.rejected,
    usage: calls.map((call) => call.usage),
    costMicros: cost,
  };
  appendFileSync(out, `${JSON.stringify(row)}\n`);
  process.stdout.write(
    `${query}: ${row.action} raw=${raw.length} shown=${checked.segments.length} ${row.ms}ms ${cost}µ$\n`,
  );
}
process.stdout.write(`toplam ${(spentMicros / 1e6).toFixed(5)} USD\n`);
