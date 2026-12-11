import { describe, expect, it } from "vitest";
import type { InterpretRequest } from "./interpreter.ts";
import { researchContext } from "./research-turn.ts";

describe("researchContext", () => {
  it("drops earlier user messages that fail the personal data filter", () => {
    const request = {
      messages: [
        { role: "user", text: "numaram 0532 123 45 67, süpürge bakıyorum" },
        { role: "user", text: "dikey süpürge olsun" },
        { role: "user", text: "tefal mi shark mı" },
      ],
      clarifyCount: 0,
      input: { kind: "text" },
    } as unknown as InterpretRequest;

    expect(researchContext(request, null).messages.map((m) => m.text)).toEqual([
      "dikey süpürge olsun",
    ]);
  });
});
