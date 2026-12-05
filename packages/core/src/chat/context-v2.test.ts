import { afterEach, describe, expect, it } from "vitest";
import {
  buildChatInput,
  compactTranscript,
  type InterpretRequest,
  type TranscriptMessage,
} from "./interpreter.ts";

/** Gercekci 12 mesajlik konusma: kullanici kisa, asistan uzun yanitlar. */
const conversation: TranscriptMessage[] = [
  { role: "user", kind: "text", text: "kablosuz kulaklık bakıyorum" },
  {
    role: "assistant",
    kind: "clarify",
    text: "Nasıl bir kulaklık düşünüyorsun? Kulak içi mi, kulak üstü mü? Spor için mi günlük kullanım için mi ayırabilirim; istersen bütçeni de söyleyebilirsin, ona göre daraltırım.",
  },
  { role: "user", kind: "option", text: "Kulak içi" },
  {
    role: "assistant",
    kind: "search",
    text: "Tamam, kulak içi kablosuz kulaklıklar için aşağıda arıyorum. Gürültü engelleme ve pil süresi burada epey fark yaratıyor; istersen bunlarla da daraltabilirim.",
  },
  { role: "user", kind: "text", text: "gürültü engelleme olsun" },
  {
    role: "assistant",
    kind: "search",
    text: "Gürültü engellemeli kulak içi kulaklıkları aşağıda arıyorum. İstersen marka ya da bütçeyle daha da daraltabilirim; renk tercihin varsa onu da ekleyebilirim.",
  },
  { role: "user", kind: "text", text: "3000 TL altı" },
  {
    role: "assistant",
    kind: "search",
    text: "3000 TL altındaki gürültü engellemeli kulak içi kulaklıklar için aşağıda arıyorum. Pil süresi ve şarj kutusu kapasitesi seçenekler arasında farklılık gösterebiliyor.",
  },
  { role: "user", kind: "text", text: "siyah olsun" },
  {
    role: "assistant",
    kind: "search",
    text: "Siyah renk tercihini de ekledim; aşağıda 3000 TL altındaki gürültü engellemeli siyah kulak içi kulaklıkları arıyorum. Marka tercihin varsa onu da ekleyebilirim.",
  },
  { role: "user", kind: "text", text: "daha uygun fiyatlı olanları göster" },
];

const request: InterpretRequest = {
  messages: conversation,
  currentIntent: {
    query: "kablosuz kulak içi kulaklık",
    category: null,
    brand: null,
    excludeBrands: [],
    colors: ["siyah"],
    size: null,
    priceMin: null,
    priceMax: 3000,
    attributes: { feature: "gürültü engelleme" },
    sort: null,
  },
  pendingQuestion: null,
  clarifyCount: 0,
  input: { kind: "text", text: "daha uygun fiyatlı olanları göster" },
};

afterEach(() => {
  delete process.env.CHAT_CONTEXT_V2;
});

describe("compressed chat context (plan F6, decision 0248)", () => {
  it("keeps the last two user messages, the last assistant message (short) and the order", () => {
    const compact = compactTranscript(conversation);
    expect(compact.map((m) => m.text.slice(0, 12))).toEqual([
      "siyah olsun",
      "Siyah renk t",
      "daha uygun f",
    ]);
    expect(compact[1]?.text.length).toBeLessThanOrEqual(200);
  });

  it("always keeps the latest message with an image or image summary", () => {
    const withImage: TranscriptMessage[] = [
      { role: "user", kind: "text", text: "buna benzer", imageSummary: "Siyah deri bot" },
      ...conversation,
    ];
    expect(compactTranscript(withImage)[0]?.imageSummary).toBe("Siyah deri bot");
  });

  it("cuts the model input by at least 40% on a 12-message conversation", () => {
    const full = buildChatInput(request).length;
    process.env.CHAT_CONTEXT_V2 = "on";
    const compact = buildChatInput(request).length;
    expect(compact).toBeLessThanOrEqual(full * 0.6);
    // Durum korunur: niyet ve son kullanici girdisi modele gider.
    const parsed = JSON.parse(buildChatInput(request));
    expect(parsed.current_intent.priceMax).toBe(3000);
    expect(parsed.messages.at(-1).text).toBe("daha uygun fiyatlı olanları göster");
  });
});
