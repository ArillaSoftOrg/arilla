import { describe, expect, it } from "vitest";
import { buildLedger } from "./ledger.ts";
import { type LedgerMessage, ledgerEventsFromMessages, queriesDisjoint } from "./ledger-events.ts";

const ask = (id: string): LedgerMessage => ({
  role: "assistant",
  kind: "clarify",
  question: { id },
});
const search = (query: string, relation?: "refine" | "new_independent"): LedgerMessage => ({
  role: "assistant",
  kind: "search",
  intent: { query },
  relation: relation ?? null,
});
const user = (kind: "text" | "option" | "skip", content = ""): LedgerMessage => ({
  role: "user",
  kind,
  content,
});

const ledgerOf = (messages: LedgerMessage[]) => buildLedger(ledgerEventsFromMessages(messages));

describe("ledger events from messages", () => {
  it("tracks answers across a refining conversation", () => {
    const ledger = ledgerOf([
      user("text", "bilgisayar"),
      ask("type"),
      user("option", "Dizüstü"),
      search("dizüstü bilgisayar"),
      ask("model_use_case"),
      user("skip"),
    ]);
    expect(ledger.answered).toEqual(["type"]);
    expect(ledger.skipped).toEqual(["use_case"]);
  });

  it("does not treat a related refinement as a new topic", () => {
    expect(queriesDisjoint("hediye", "anne doğum günü hediyesi")).toBe(false);
    expect(queriesDisjoint("bilgisayar", "oyun dizüstü bilgisayar")).toBe(false);
  });

  it("clears the ledger when the topic changes without a stored relation", () => {
    const ledger = ledgerOf([
      search("telefon"),
      ask("type"),
      user("skip"),
      search("bebek arabası"),
    ]);
    expect(ledger.skipped).toEqual([]);
  });

  it("trusts a stored relation over the word-overlap heuristic", () => {
    const stays = ledgerOf([ask("type"), user("skip"), search("tamamen farklı", "refine")]);
    expect(stays.skipped).toEqual(["type"]);
    const resets = ledgerOf([
      ask("type"),
      user("skip"),
      search("telefon kılıfı", "new_independent"),
    ]);
    expect(resets.skipped).toEqual([]);
  });

  it("records delegation typed as free text after a question", () => {
    const ledger = ledgerOf([ask("model_use_case"), user("text", "sen seç")]);
    expect(ledger.delegated).toEqual(["use_case"]);
  });

  it("keeps a question whose facet is unknown as pending without settling anything wrong", () => {
    const ledger = ledgerOf([{ role: "assistant", kind: "clarify", question: null }, user("skip")]);
    expect(ledger.skipped).toEqual([]);
  });
});

describe("delegation through an explicit 'any' option", () => {
  it("settles the facet as delegated even when the label is unusual", () => {
    const ledger = buildLedger(
      ledgerEventsFromMessages([
        {
          role: "assistant",
          kind: "clarify",
          question: {
            id: "q",
            facet: "type",
            options: [{ value: "a" }, { value: "x", any: true }],
          },
        },
        { role: "user", kind: "option", content: "Hepsi iyi", value: "x" },
      ]),
    );
    expect(ledger.delegated).toEqual(["type"]);
    expect(ledger.answered).toEqual([]);
  });
});

describe("ledgerEventsFromMessages: aramayla birlikte sorulan soru (karar 0308)", () => {
  it("search mesajindaki soru 'asked' olayi uretir ve sonraki secenek cevabi onunla eslesir", () => {
    const events = ledgerEventsFromMessages([
      { role: "user", kind: "text", content: "televizyon" },
      {
        role: "assistant",
        kind: "search",
        intent: { query: "televizyon" },
        question: {
          id: "use_case",
          facet: "use_case",
          options: [{ value: "any", label: "Fark etmez", any: true }],
        },
      },
      { role: "user", kind: "option", content: "Fark etmez", value: "any" },
    ]);
    expect(events.map((e) => e.type)).toEqual(["answer", "asked", "answer"]);
    expect(events[2]).toMatchObject({ delegate: true });
  });
});
