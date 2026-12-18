import { describe, expect, it } from "vitest";
import type { LlmClient, LlmJsonRequest } from "../../llm/client.ts";
import type { InterpretRequest } from "../interpreter.ts";
import { CHAT_INSTRUCTIONS, GeminiChatInterpreter, interpretTurn } from "../interpreter.ts";
import { GUIDANCE_INSTRUCTIONS, GUIDANCE_MAX_OUTPUT_TOKENS } from "./guidance.ts";

const USAGE = { inputTokens: 10, outputTokens: 5, thoughtTokens: 0, totalTokens: 15 };

function client(value: unknown) {
  const seen: LlmJsonRequest[] = [];
  const llm = {
    modelVersion: "test-model",
    async generateJson(req: LlmJsonRequest) {
      seen.push(req);
      return { value, usage: USAGE, modelVersion: "test-model" };
    },
  } as unknown as LlmClient;
  return { llm, seen };
}

function request(overrides: Partial<InterpretRequest> = {}): InterpretRequest {
  return {
    messages: [{ role: "user", kind: "text", text: "powerbank" }],
    currentIntent: null,
    pendingQuestion: null,
    clarifyCount: 0,
    input: { kind: "text", text: "powerbank" },
    ...overrides,
  };
}

const CLARIFY_WITH_GUIDANCE = {
  action: "clarify",
  message: "Önce seçerken neye bakacağını anlatayım.",
  question: {
    id: "capacity",
    title: "Günlük kullanımın nasıl?",
    options: [
      { label: "Hafif", description: null, value: "light" },
      { label: "Yoğun", description: null, value: "heavy" },
    ],
  },
  intent: null,
  guidance: [
    {
      kind: "general",
      text: "Kapasite mAh ile verilir; dönüşüm kaybı nedeniyle gerçek şarj sayısı daha düşüktür.",
    },
    { kind: "about_shown", text: "Listedeki ilk ürün daha iyi." },
  ],
};

describe("guidance: yorumlayici baglantisi", () => {
  it("bayrak kapaliyken istem, sema ve belirtec tavani degismez; rehber okunmaz", async () => {
    const { llm, seen } = client(CLARIFY_WITH_GUIDANCE);
    const outcome = await interpretTurn(new GeminiChatInterpreter(llm), request());
    const req = seen[0] as LlmJsonRequest;
    expect(req.systemInstruction).not.toContain(GUIDANCE_INSTRUCTIONS);
    expect(JSON.stringify(req.schema)).not.toContain('"guidance"');
    expect(req.maxOutputTokens).not.toBe(GUIDANCE_MAX_OUTPUT_TOKENS);
    expect(outcome.kind === "turn" && "guidance" in outcome).toBe(false);
  });

  it("bayrak aciksa ayni cagrida rehber istenir; ham parcalar sonuca tasinir (dogrulanmamis)", async () => {
    const { llm, seen } = client(CLARIFY_WITH_GUIDANCE);
    const outcome = await interpretTurn(
      new GeminiChatInterpreter(llm),
      request({ guidance: true }),
    );
    expect(seen).toHaveLength(1); // ek cagri yok
    const req = seen[0] as LlmJsonRequest;
    expect(req.systemInstruction).toContain(CHAT_INSTRUCTIONS);
    expect(req.systemInstruction).toContain(GUIDANCE_INSTRUCTIONS);
    expect(JSON.stringify(req.schema)).toContain('"guidance"');
    expect(req.maxOutputTokens).toBe(GUIDANCE_MAX_OUTPUT_TOKENS);
    expect(outcome.kind).toBe("turn");
    if (outcome.kind === "turn") {
      expect(outcome.source).toBe("model");
      expect(outcome.guidance).toHaveLength(2);
    }
  });

  it("rehber parcasinda baglanti tum turu dusurmez (yalniz rehber dogrulayicida elenir)", async () => {
    const { llm } = client({
      ...CLARIFY_WITH_GUIDANCE,
      guidance: [{ kind: "general", text: "Ayrıntı için https://ornek.com sitesine bak." }],
    });
    const outcome = await interpretTurn(
      new GeminiChatInterpreter(llm),
      request({ guidance: true }),
    );
    expect(outcome.kind === "turn" && outcome.source).toBe("model");
  });

  const FACTS = [
    {
      id: "p1",
      title: "X robot supurge",
      brand: null,
      store: "A",
      price_try: 100,
      offer_count: 1,
    },
  ] as never;

  it("urun gercekleri verilen cevap turunda da rehber istenir (karar 0311)", async () => {
    const { llm, seen } = client({ ...CLARIFY_WITH_GUIDANCE });
    await interpretTurn(
      new GeminiChatInterpreter(llm),
      request({ guidance: true, resultFacts: FACTS }),
    );
    const req = seen[0] as LlmJsonRequest;
    expect(req.systemInstruction).toContain(GUIDANCE_INSTRUCTIONS);
    expect(JSON.stringify(req.schema)).toContain('"guidance"');
  });

  it("urun kanitiyla dogrulanamayan cevap + rehber: kaynak cumlesi + rehber, urun ozeti DEGIL", async () => {
    const { llm } = client({
      action: "answer",
      message: "",
      question: null,
      intent: null,
      answer: { paragraphs: [{ text: "Lidar daha iyidir.", evidence: [] }] },
      guidance: [
        {
          kind: "general",
          text: "Lidar lazerle çevreyi tarar; kamera tabanlı sistemler görüntüden harita çıkarır ve ışığa daha duyarlıdır.",
        },
      ],
    });
    const outcome = await interpretTurn(
      new GeminiChatInterpreter(llm),
      request({ guidance: true, resultFacts: FACTS }),
    );
    expect(outcome.kind).toBe("turn");
    if (outcome.kind === "turn" && outcome.turn.action === "answer") {
      expect(outcome.turn.answer?.validated).toBe(false);
      expect(outcome.turn.message).toContain("genel bilgiyle");
      expect(outcome.turn.message).not.toContain("özet");
      expect(outcome.guidance).toHaveLength(1);
    }
  });

  it("önceki rehber modele girer (tekrar önleme); yoksa alan hiç eklenmez", async () => {
    const { llm, seen } = client({ ...CLARIFY_WITH_GUIDANCE });
    await interpretTurn(
      new GeminiChatInterpreter(llm),
      request({ guidance: true, earlierGuidance: ["Lidar lazerle çevreyi tarar."] }),
    );
    expect(JSON.parse((seen[0] as LlmJsonRequest).input).earlier_guidance).toEqual([
      "Lidar lazerle çevreyi tarar.",
    ]);
    const second = client({ ...CLARIFY_WITH_GUIDANCE });
    await interpretTurn(new GeminiChatInterpreter(second.llm), request({ guidance: true }));
    expect(JSON.parse((second.seen[0] as LlmJsonRequest).input)).not.toHaveProperty(
      "earlier_guidance",
    );
  });
});
