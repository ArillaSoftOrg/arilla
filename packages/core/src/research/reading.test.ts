import { describe, expect, it } from "vitest";
import { buildTable, validateSentence } from "./report.ts";
import { composeAnswer } from "./synthesis.ts";
import type { Claim } from "./types.ts";

const claim = (id: string, entity: string, attribute: string, value: string): Claim => ({
  id,
  sourceId: "s1",
  entity,
  attribute,
  value,
  quote: `${attribute} ${value}`,
  kind: "spec",
});
const ENTITIES = ["Dyson V8 Absolute", "Arzum AR4075"];

describe("okunabilir araştırma cevabı (karar 0277)", () => {
  it("kalın işareti model ve kanıt denetimini atlatmaz", () => {
    const claims = new Map([["c1", claim("c1", ENTITIES[0] as string, "pil ömrü", "40 dakika")]]);
    const check = (text: string) =>
      validateSentence({ text, claimIds: ["c1"], inference: false }, claims, ENTITIES);
    expect(check("**AR4075** 40 dakika çalışır.")).toBe("wrong_entity_evidence");
    expect(check("V8 Absolute **90** dakika çalışır.")).toBe("unevidenced_number");
    expect(check("**V8 Absolute** 40 dakika çalışır.")).toBeNull();
  });

  it("farklı güç ölçüleri aynı tablo satırında kıyaslanmaz", () => {
    const table = buildTable(
      [
        claim("c1", "A", "emiş gücü", "115 AW"),
        claim("c2", "B", "emiş gücü", "150 AW"),
        claim("c3", "C", "emiş gücü", "800 W"),
      ],
      ["A", "B", "C"],
    );
    expect(table.map((r) => [r.attribute, r.cells.length])).toEqual([["Emiş gücü (AW)", 2]]);
  });

  it("başlık, alt başlık ve listeyi korur; kanıtsız sayılı ana başlığı atar", async () => {
    const sentence = {
      text: "- V8 Absolute **40 dakika** çalışır.",
      claimIds: ["c1"],
      inference: false,
    };
    const compose = (title: string) =>
      composeAnswer({
        question: "nasıl",
        criteria: ["pil"],
        entities: ENTITIES,
        aliases: {},
        claims: [claim("c1", ENTITIES[0] as string, "pil ömrü", "40 dakika")],
        sources: [],
        canRevise: () => false,
        ask: async (request) =>
          request.input.startsWith("#0")
            ? { results: [0, 1].map((index) => ({ index, supported: true, reason: "" })) }
            : {
                title,
                verdict: [sentence],
                sections: [
                  { title: "## Pil", sub: true, list: true, sentences: [{ ...sentence }] },
                ],
                unknowns: [],
              },
      });
    const answer = await compose("V8 Absolute incelemesi");
    expect(answer.title).toBe("V8 Absolute incelemesi");
    expect(answer.verdict[0]?.text).toBe("V8 Absolute **40 dakika** çalışır.");
    expect(answer.sections[0]).toMatchObject({ title: "Pil", sub: true, list: true });
    expect((await compose("60 dakikalık süpürge")).title).toBe("");
    expect((await compose("En iyi süpürge")).title).toBe("");
  });
});
