/**
 * Rehber DERINLIGI kok neden tanisi (karar 0308). GERCEK model cagirir (ucretli, kucuk); DB'ye dokunmaz.
 *
 * Ayni mevcut model (`gemini-3.1-flash-lite`, minimal dusunme) ve ayni girdiler, farkli KONTROL kosullari:
 *   A  mevcut sozlesme (uretim)
 *   B  cikti token tavani x2
 *   C  sema: guidance maxItems / maxLength kaldirildi
 *   D  B + C ("ayni sozlesme, daha az kisitli")
 *   E  yalniz rehber gorevi (niyet cikarma YOK): ayni rehber istemi, ayri sema
 *   F  E + teshis amacli "ayrintili, gerekceli" yonergesi (uretime GIRMEZ)
 *
 * Her kosul icin HAM model ciktisi (karakter, parca) ile dogrulayici sonrasi GOSTERILEN cevap ayri raporlanir
 * (dogrulayici kaybi), ayrica cikti/dusunme token'i ve tavana dayanma. Yargic yoktur: yapay zeka yargici
 * gevsek oldugu icin burada yalnizca OLCULEBILIR nicelikler raporlanir; metinler elle okunur.
 *
 *   CHAT_DEPTH_DIAG_CONFIRM=yes CHAT_CLARIFY_V2=on CHAT_MODEL_QUESTION=on CHAT_SUBTYPE_INTENT=on \
 *   CHAT_CLARIFY_POLICY=on node --env-file=<anahtar dosyasi> --experimental-transform-types \
 *     --no-warnings scripts/chat-depth-diagnostic.ts <cikti.jsonl> "<sorgu>"...
 */
import { appendFileSync, writeFileSync } from "node:fs";
import {
  GUIDANCE_INSTRUCTIONS,
  parseGuidance,
  validateGuidance,
  withGuidance,
} from "../src/chat/guidance/guidance.ts";
import { GeminiChatInterpreter, interpretTurn } from "../src/chat/interpreter.ts";
import type { LlmCall, LlmClient, LlmJsonRequest, LlmJsonResult } from "../src/llm/client.ts";
import { GeminiClient } from "../src/llm/gemini.ts";

if (process.env.CHAT_DEPTH_DIAG_CONFIRM !== "yes") {
  process.stdout.write("reddedildi: CHAT_DEPTH_DIAG_CONFIRM=yes gerekir\n");
  process.exit(2);
}
const apiKey = process.env.GEMINI_API_KEY?.trim();
const [out, ...queries] = process.argv.slice(2);
if (!apiKey || !out || queries.length === 0) {
  process.stdout.write("kullanim: <cikti.jsonl> <sorgu>...\n");
  process.exit(2);
}
writeFileSync(out, "");

const real = new GeminiClient(apiKey, { thinkingLevel: "minimal" });
type Variant = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H";
const VARIANTS: Variant[] = (process.env.CHAT_DEPTH_DIAG_VARIANTS ?? "A,B,C,D,E,F,G,H")
  .split(",")
  .map((v) => v.trim() as Variant);

const DIAG_DEPTH =
  "TEŞHİS: Cevabı kullanıcının karar vermesini kolaylaştıracak ayrıntıda yaz: her parça bir ölçütü ya da farkı gerekçesiyle, hangi durumda tercihin değiştiğiyle birlikte açıklasın.";

function relax(schema: Record<string, unknown>): Record<string, unknown> {
  const copy = structuredClone(schema) as {
    properties?: {
      guidance?: { maxItems?: number; items?: { properties?: { text?: Record<string, unknown> } } };
    };
  };
  const guidance = copy.properties?.guidance;
  if (guidance) {
    // biome-ignore lint/performance/noDelete: tek seferlik teshis
    delete guidance.maxItems;
    const text = guidance.items?.properties?.text;
    if (text) delete text.maxLength;
  }
  return copy as Record<string, unknown>;
}

interface Capture {
  value: unknown;
  calls: LlmCall[];
}

function wrapped(variant: Variant, query: string, capture: Capture): LlmClient {
  return {
    modelVersion: real.modelVersion,
    async generateJson(request: LlmJsonRequest): Promise<LlmJsonResult> {
      let req: LlmJsonRequest = request;
      if (variant === "B" || variant === "D") {
        req = { ...req, maxOutputTokens: (req.maxOutputTokens ?? 2400) * 2 };
      }
      if (variant === "C" || variant === "D") req = { ...req, schema: relax(req.schema) };
      if (variant === "G" || variant === "H") {
        // Sema sirasi: guidance ILK alan (model once rehberi, sonra niyeti yazar).
        const schema = structuredClone(req.schema) as { properties?: Record<string, unknown> };
        if (schema.properties?.guidance) {
          const { guidance, ...rest } = schema.properties;
          schema.properties = { guidance, ...rest };
        }
        req = { ...req, schema: schema as Record<string, unknown> };
        if (variant === "H") {
          // Rehber istemi EN BASA tasinir (niyet cikarma istemi arkada kalir).
          req = {
            ...req,
            systemInstruction: `${GUIDANCE_INSTRUCTIONS}\n${req.systemInstruction.replace(GUIDANCE_INSTRUCTIONS, "")}`,
          };
        }
      }
      if (variant === "E" || variant === "F") {
        req = {
          systemInstruction: [
            "Sen bir alışveriş danışmanısın. Kullanıcı bir ürün ihtiyacı yazdı. Yalnızca guidance alanını üret.",
            GUIDANCE_INSTRUCTIONS,
            ...(variant === "F" ? [DIAG_DEPTH] : []),
          ].join("\n"),
          input: JSON.stringify({ kullanici_mesaji: query }),
          schema: withGuidance({ type: "object", properties: {}, required: [] }),
          maxOutputTokens: 2400,
        };
      }
      const result = await real.generateJson(req, {
        onCall: (call) => {
          capture.calls.push(call);
        },
      });
      capture.value = result.value;
      return result;
    },
  };
}

for (const query of queries) {
  for (const variant of VARIANTS) {
    const capture: Capture = { value: null, calls: [] };
    const interpreter = new GeminiChatInterpreter(wrapped(variant, query, capture));
    const started = Date.now();
    let action: string | null = null;
    let message = "";
    try {
      const outcome = await interpretTurn(
        {
          modelVersion: interpreter.modelVersion,
          interpret: (request, options) => interpreter.interpret(request, options),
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
      if (outcome.kind === "turn") {
        action = outcome.turn.action;
        message = outcome.turn.message;
      }
    } catch {
      action = "error";
    }
    // Variant E/F: tur cozumlenemez (sema farkli); ham cikti yine yakalanir.
    const raw = parseGuidance(capture.value);
    const checked = validateGuidance(raw, { shownTitles: [] });
    const usage = capture.calls[0]?.usage ?? null;
    const row = {
      query,
      variant,
      ms: Date.now() - started,
      action,
      message,
      rawSegments: raw.length,
      rawChars: raw.reduce((n, s) => n + s.text.length, 0),
      shownSegments: checked.segments.length,
      shownChars: checked.segments.reduce((n, s) => n + s.length, 0),
      rejected: checked.rejected,
      outputTokens: usage?.outputTokens ?? null,
      thoughtTokens: usage?.thoughtTokens ?? null,
      inputTokens: usage?.inputTokens ?? null,
      requests: capture.calls.length,
      guidance: checked.segments,
    };
    appendFileSync(out, `${JSON.stringify(row)}\n`);
    process.stdout.write(
      `${variant} ${query}: seg ${row.rawSegments}->${row.shownSegments} chars ${row.rawChars}->${row.shownChars} out=${row.outputTokens} ${row.ms}ms\n`,
    );
  }
}
