import { describe, expect, it } from "vitest";
import { emptyLedger } from "../clarification/ledger.ts";
import type { ClarifyQuestion, ModelTurn } from "./contract.ts";
import { imageSuggestions, isImageTurn } from "./image-context.ts";
import type { InterpretRequest } from "./interpreter.ts";
import { decideNextStep } from "./next-step.ts";

const question: ClarifyQuestion = {
  id: "edition",
  facet: "edition",
  title: "Hangi sürüm?",
  options: [
    { label: "Temel oyun", value: "base", share: 0.4 },
    { label: "DLC", value: "dlc", share: 0.4 },
    { label: "Fark etmez", value: "any", share: 0.2 },
  ],
  allowCustomAnswer: true,
  skippable: true,
  importance: 0.8,
};

const search: ModelTurn = {
  action: "search",
  message: "Oyun kapağı görünüyor.",
  intent: {
    reset: true,
    clear: true,
    remove: [],
    query: "euro truck simulator 2",
    relation: "new_independent",
  },
  suggestedQuestion: { facet: "type", question },
};

const request = (input: InterpretRequest["input"], clarifyCount = 0): InterpretRequest => ({
  messages: [{ role: "user", kind: "text", text: "" }],
  currentIntent: null,
  pendingQuestion: null,
  clarifyCount,
  input,
});

describe("fotoğraflı tur (karar 0336)", () => {
  it("aranabilen üründe soru aramayı engellemez", () => {
    const step = decideNextStep({
      turn: search,
      request: request({ kind: "text", text: "" }),
      profile: null,
      ledger: emptyLedger(),
      imageTurn: true,
    });
    expect(step.ask).toBe(false);
    expect(step.turn).toBe(search);
  });

  it("metin turunda aynı öneri eskisi gibi sorulur", () => {
    const step = decideNextStep({
      turn: search,
      request: request({ kind: "text", text: "oyun" }),
      profile: null,
      ledger: emptyLedger(),
    });
    expect(step.ask).toBe(true);
  });

  it("atlanan soru, model yeni konu dese de tekrar sorulmaz", () => {
    const step = decideNextStep({
      turn: search,
      request: request({ kind: "skip", questionId: "edition" }, 1),
      profile: null,
      ledger: { ...emptyLedger(), asked: ["edition"], skipped: ["edition"] },
    });
    expect(step.ask).toBe(false);
  });

  it("ürün seçilemiyorsa modelin sorusu korunur", () => {
    const clarify: ModelTurn = { action: "clarify", message: "Hangisi?", question };
    const step = decideNextStep({
      turn: clarify,
      request: {
        ...request({ kind: "text", text: "" }),
        image: { mimeType: "image/jpeg", dataBase64: "" },
      },
      profile: null,
      ledger: emptyLedger(),
      imageTurn: true,
    });
    expect(step.turn).toBe(clarify);
  });

  it("atla/seçenek cevabı görsel turunu sürdürür, yeni yazılı mesaj sürdürmez", () => {
    const image = { role: "user", kind: "text", attachmentId: "a" };
    const ask = { role: "assistant", kind: "clarify" };
    expect(isImageTurn([image, ask, { role: "user", kind: "skip" }])).toBe(true);
    expect(isImageTurn([image, ask, { role: "user", kind: "text" }])).toBe(false);
  });

  it("öneriler 'fark etmez' seçeneğini taşımaz", () => {
    expect(imageSuggestions(question.options)).toEqual(["Temel oyun", "DLC"]);
  });
});
