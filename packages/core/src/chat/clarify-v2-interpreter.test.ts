import { afterEach, describe, expect, it, vi } from "vitest";
import type { LlmClient, LlmJsonRequest } from "../llm/client.ts";
import {
  CLARIFY_V2_INSTRUCTIONS,
  fallbackTurn,
  GeminiChatInterpreter,
  type InterpretRequest,
} from "./interpreter.ts";

const USAGE = { inputTokens: 1, outputTokens: 1, thoughtTokens: 0, totalTokens: 2 };
const SEARCH = {
  action: "search",
  message: "x",
  question: null,
  intent: { reset: false, clear: false, query: "x", remove: [] },
};

function capture() {
  const requests: LlmJsonRequest[] = [];
  const client = {
    modelVersion: "test-model",
    async generateJson(request: LlmJsonRequest) {
      requests.push(request);
      return { value: SEARCH, usage: USAGE, modelVersion: "test-model" };
    },
  } as unknown as LlmClient;
  return { requests, interpreter: new GeminiChatInterpreter(client) };
}

const request: InterpretRequest = {
  messages: [{ role: "user", kind: "text", text: "bir şey" }],
  currentIntent: null,
  pendingQuestion: null,
  clarifyCount: 0,
  input: { kind: "text", text: "bir şey" },
};

afterEach(() => vi.unstubAllEnvs());

describe("GeminiChatInterpreter with CHAT_CLARIFY_V2 (decision 0283)", () => {
  it("is unchanged while the flag is off", async () => {
    const { requests, interpreter } = capture();
    await interpreter.interpret(request);
    expect(requests[0]?.systemInstruction).not.toContain(CLARIFY_V2_INSTRUCTIONS);
    expect(JSON.stringify(requests[0]?.schema)).not.toContain('"importance"');
  });

  it.each(["shadow", "on"])(
    "adds the v2 question fields and instructions when %s",
    async (mode) => {
      vi.stubEnv("CHAT_CLARIFY_V2", mode);
      const { requests, interpreter } = capture();
      await interpreter.interpret(request);
      expect(requests[0]?.systemInstruction).toContain(CLARIFY_V2_INSTRUCTIONS);
      expect(JSON.stringify(requests[0]?.schema)).toContain('"importance"');
    },
  );

  it("keeps the instructions free of category names", () => {
    expect(CLARIFY_V2_INSTRUCTIONS).not.toMatch(/bilgisayar|telefon|mutfak|parfüm|mobilya|elbise/i);
  });

  it("does not say 'I did not understand' after a skip when the flag is on, and keeps the old text when off", () => {
    const skipRequest: InterpretRequest = {
      messages: [
        { role: "user", kind: "text", text: "hediye arıyorum" },
        { role: "assistant", kind: "clarify", text: "Kimin için?" },
        { role: "user", kind: "skip", text: "" },
      ],
      currentIntent: null,
      pendingQuestion: { id: "recipient", title: "Kimin için?" },
      clarifyCount: 1,
      input: { kind: "skip", questionId: "recipient" },
    };
    vi.stubEnv("CHAT_CLARIFY_V2", "on");
    const on = fallbackTurn(skipRequest);
    expect(on.action === "search" && on.message).toMatch(/^Tamam, elimdekilerle/);
    vi.stubEnv("CHAT_CLARIFY_V2", "");
    const off = fallbackTurn(skipRequest);
    expect(off.action === "search" && off.message).toMatch(/^Mesajını tam anlayamadım/);
  });
});
