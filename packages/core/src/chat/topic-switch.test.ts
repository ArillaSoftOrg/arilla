import { describe, expect, it } from "vitest";
import { emptyIntent } from "./intent.ts";
import { type InterpretRequest, impliesNewTopic } from "./interpreter.ts";

const computer = { ...emptyIntent("bilgisayar"), attributes: { use_case: "öğrenci" } };

function req(text: string, over: Partial<InterpretRequest> = {}): InterpretRequest {
  return {
    messages: [{ role: "user", kind: "text", text }],
    currentIntent: computer,
    pendingQuestion: null,
    clarifyCount: 0,
    input: { kind: "text", text },
    ...over,
  };
}
const patch = (query: string, extra: Record<string, unknown> = {}) =>
  ({ reset: false, clear: false, remove: [], query, ...extra }) as never;

describe("impliesNewTopic (karar 0283)", () => {
  it("bilgisayar -> okul -> iPhone: model refine dese bile yeni konu", () => {
    expect(impliesNewTopic(patch("iphone", { relation: "refine" }), req("iPhone"))).toBe(true);
    expect(impliesNewTopic(patch("iphone"), req("iPhone"))).toBe(false); // relation yok: eski sözleşme
  });
  it("ayni konunun daraltilmasi yeni konu sayilmaz", () => {
    expect(
      impliesNewTopic(patch("oyun bilgisayarı", { relation: "refine" }), req("oyun için")),
    ).toBe(false);
  });
  it("model zaten new_* dediyse ya da secenek cevabiysa dokunmaz", () => {
    expect(impliesNewTopic(patch("iphone", { relation: "new_related" }), req("iPhone"))).toBe(
      false,
    );
    expect(
      impliesNewTopic(
        patch("iphone"),
        req("iPhone", { input: { kind: "option", label: "x", value: "x" } as never }),
      ),
    ).toBe(false);
  });
  it("onceki konuya donus ipucu varsa dokunmaz; onceki niyet yoksa da", () => {
    expect(impliesNewTopic(patch("iphone"), req("önceki iphone"))).toBe(false);
    expect(impliesNewTopic(patch("iphone"), req("iPhone", { currentIntent: null }))).toBe(false);
  });
});
