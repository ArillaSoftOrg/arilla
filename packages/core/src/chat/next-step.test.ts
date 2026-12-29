import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildLedger } from "../clarification/ledger.ts";
import type { FacetProfileView } from "../clarification/policy.ts";
import {
  CARRY_FILTERS_VALUE,
  type ClarifyQuestion,
  FRESH_SEARCH_VALUE,
  type ModelTurn,
} from "./contract.ts";
import { groundSkipQuery, keepTopicOnAnswer } from "./intent.ts";
import type { InterpretRequest } from "./interpreter.ts";
import { clarifyV2Mode, decideNextStep, softAsk } from "./next-step.ts";

const profile: FacetProfileView = {
  productCount: 50_000,
  priceP10: 30_000,
  priceP25: 120_000,
  priceP50: 450_000,
  priceP75: 1_480_000,
  priceP90: 3_500_000,
  topBrands: [],
  brandFill: 0,
  attributes: {},
};

const question = (facet: string, ...labels: string[]): ClarifyQuestion => ({
  id: facet,
  title: `${facet}?`,
  options: labels.map((label) => ({ label, value: label.toLowerCase() })),
  allowCustomAnswer: true,
  skippable: true,
  facet,
});

const request = (text: string, over: Partial<InterpretRequest> = {}): InterpretRequest => ({
  messages: [{ role: "user", kind: "text", text }],
  currentIntent: null,
  pendingQuestion: null,
  clarifyCount: 0,
  input: { kind: "text", text },
  ...over,
});

const search = (query: string, extra: Partial<Extract<ModelTurn, { action: "search" }>> = {}) =>
  ({
    action: "search",
    message: "Arıyorum.",
    intent: { reset: true, clear: false, remove: [], query, relation: "new_independent" },
    ...extra,
  }) as ModelTurn;

const none = buildLedger([]);

describe("decideNextStep (decision 0283)", () => {
  it("asks the model's question on a broad query and uses the model's own message for a clarify turn", () => {
    const turn: ModelTurn = {
      action: "clarify",
      message: "Hangi türü arıyorsun?",
      question: question("type", "A", "B", "C"),
    };
    const step = decideNextStep({ turn, request: request("şey"), profile: null, ledger: none });
    expect(step.ask).toBe(true);
    if (step.ask && step.turn.action === "clarify") {
      expect(step.turn.message).toBe("Hangi türü arıyorsun?");
    }
  });

  it("does not let word count veto a question the model itself asked, but keeps it for suggestions", () => {
    const text = "mutfak için bir şeyler lazım evde yer dar";
    const clarify: ModelTurn = {
      action: "clarify",
      message: "Hangi tür?",
      question: { ...question("type", "A", "B", "C", "D"), importance: 0.95 },
    };
    const asked = decideNextStep({
      turn: clarify,
      request: request(text),
      profile: null,
      ledger: none,
    });
    expect(asked.ask).toBe(true);
    // Ayni metin, model aramayi yeterli bulup yalniz oneri verirse: eski siki davranis (zorlama yok).
    const suggested = search(text, {
      suggestedQuestion: {
        facet: "type",
        question: { ...question("type", "A", "B", "C", "D"), importance: 0.8 },
      },
    });
    const kept = decideNextStep({
      turn: suggested,
      request: request(text),
      profile: null,
      ledger: none,
    });
    expect(kept.ask).toBe(false);
  });

  it("does not ask when the query is an exact product", () => {
    const turn = search("x1c9 pro", {
      suggestedQuestion: { facet: "use_case", question: question("use_case", "A", "B") },
    });
    const step = decideNextStep({ turn, request: request("x1c9 pro"), profile, ledger: none });
    expect(step.ask).toBe(false);
  });

  it("never re-asks a facet the user skipped, answered or delegated", () => {
    const turn = search("şey", {
      suggestedQuestion: { facet: "use_case", question: question("use_case", "A", "B", "C") },
    });
    for (const events of [
      [
        { type: "asked", facet: "use_case", options: ["a", "b", "c"] },
        { type: "answer", kind: "skip", text: "" },
      ],
      [
        { type: "asked", facet: "use_case", options: ["a", "b", "c"] },
        { type: "answer", kind: "option", text: "A" },
      ],
    ] as const) {
      const turnCont = {
        ...turn,
        intent: { ...(turn as { intent: object }).intent, reset: false, relation: "refine" },
      } as ModelTurn;
      const step = decideNextStep({
        turn: turnCont,
        request: request("şey", { currentIntent: null }),
        profile: null,
        ledger: buildLedger(events as never),
      });
      expect(step.ask).toBe(false);
    }
  });

  it("allows a deeper question on the same facet when its options clearly differ", () => {
    const events = [
      { type: "asked", facet: "type", options: ["Küçük aletler", "Gereçler"] },
      { type: "answer", kind: "option", text: "Küçük aletler" },
    ] as const;
    const turn = search("küçük aletler", {
      intent: {
        reset: false,
        clear: false,
        remove: [],
        query: "küçük aletler",
        relation: "refine",
      },
      suggestedQuestion: {
        facet: "type",
        question: { ...question("type", "Kahve makinesi", "Airfryer", "Blender"), importance: 0.9 },
      },
    });
    const step = decideNextStep({
      turn,
      request: request("Küçük aletler", {
        clarifyCount: 1,
        input: { kind: "option", questionId: "type", value: "x", label: "Küçük aletler" },
        messages: [
          { role: "user", kind: "text", text: "mutfak" },
          { role: "user", kind: "option", text: "Küçük aletler" },
        ],
      }),
      profile: null,
      ledger: buildLedger(events as never),
    });
    expect(step.ask).toBe(true);
  });

  it("stops asking once the user delegated the choice", () => {
    const ledger = buildLedger([
      { type: "asked", facet: "use_case", options: [] },
      { type: "answer", kind: "text", text: "sen seç" },
    ]);
    const turn: ModelTurn = {
      action: "clarify",
      message: "Peki?",
      question: question("type", "A", "B", "C"),
    };
    const step = decideNextStep({
      turn,
      request: request("sen seç", { clarifyCount: 1 }),
      profile: null,
      ledger,
    });
    expect(step.ask).toBe(false);
    if (!step.ask) expect(step.reason).toBe("delegated");
  });

  it("lets a relation question and image clarifications through untouched", () => {
    const relation: ModelTurn = {
      action: "clarify",
      message: "Filtreleri taşıyayım mı?",
      question: {
        ...question("relation", "Evet", "Hayır"),
        options: [
          { label: "Evet", value: "carry_filters" },
          { label: "Hayır", value: "fresh_search" },
        ],
      },
    };
    const step = decideNextStep({ turn: relation, request: request("x"), profile, ledger: none });
    expect(step.ask).toBe(false);
    expect(step.turn).toBe(relation);
  });

  it("falls back to a catalog budget question only when no contextual question competes", () => {
    const turn = search("şey");
    const step = decideNextStep({ turn, request: request("şey"), profile, ledger: none });
    expect(step.ask).toBe(true);
    if (step.ask) {
      expect(step.facet).toBe("budget");
      expect(step.source).toBe("facet");
      if (step.turn.action === "clarify") {
        expect(step.turn.message).toBe(step.turn.question.title);
        expect(step.turn.question.options).toHaveLength(4);
      }
    }
  });

  it("prefers a contextual model question over the generic catalog budget", () => {
    const turn = search("şey", {
      suggestedQuestion: {
        facet: "type",
        question: { ...question("type", "A", "B", "C"), importance: 0.9 },
      },
    });
    const step = decideNextStep({ turn, request: request("şey"), profile, ledger: none });
    expect(step.ask && step.facet).toBe("type");
  });

  it("respects the consecutive question limit", () => {
    const turn: ModelTurn = {
      action: "clarify",
      message: "?",
      question: question("type", "A", "B", "C"),
    };
    const step = decideNextStep({
      turn,
      request: request("şey", { clarifyCount: 2 }),
      profile: null,
      ledger: none,
    });
    expect(step.ask).toBe(false);
  });

  it("turns a director question into one candidate that the ledger can veto", () => {
    const turn = search("şey");
    const director = { message: "Ne için kullanacaksın?", question: null };
    const asked = decideNextStep({
      turn,
      request: request("şey"),
      profile: null,
      ledger: none,
      director,
    });
    expect(asked.ask && asked.source).toBe("director");
    const vetoed = decideNextStep({
      turn: {
        ...turn,
        intent: { ...(turn as { intent: object }).intent, reset: false, relation: "refine" },
      } as ModelTurn,
      request: request("şey"),
      profile: null,
      ledger: buildLedger([
        { type: "asked", facet: "open" },
        { type: "answer", kind: "text", text: "ofis için" },
      ]),
      director,
    });
    expect(vetoed.ask).toBe(false);
  });

  it("uses a sane model budget question instead of the catalog bands", () => {
    const modelBudget: ClarifyQuestion = {
      ...question("budget", "20.000 TL altı", "20.000 - 40.000 TL", "40.000 TL üstü"),
      importance: 0.9,
    };
    const turn = search("şey", {
      suggestedQuestion: { facet: "budget", question: modelBudget },
    });
    const step = decideNextStep({ turn, request: request("şey"), profile, ledger: none });
    expect(step.ask).toBe(true);
    if (step.ask) {
      expect(step.source).toBe("intent_model");
      expect(step.turn.action === "clarify" && step.turn.question.options[0]?.label).toBe(
        "20.000 TL altı",
      );
    }
  });

  it("drops a model budget question that has no usable amounts, and untrusted catalog bands", () => {
    const bad: ClarifyQuestion = question("budget", "Ucuz", "Orta", "Pahalı");
    const turn = search("şey", { suggestedQuestion: { facet: "budget", question: bad } });
    const untrusted = { ...profile, productCount: 100 };
    const step = decideNextStep({
      turn,
      request: request("şey"),
      profile: untrusted,
      ledger: none,
    });
    expect(step.ask).toBe(false);
  });

  it("leaves answer turns alone", () => {
    const turn: ModelTurn = { action: "answer", message: "x", answer: {} };
    expect(decideNextStep({ turn, request: request("x"), profile, ledger: none }).turn).toBe(turn);
  });

  it("reads the flag from the environment, off by default", () => {
    expect(clarifyV2Mode({})).toBe("off");
    expect(clarifyV2Mode({ CHAT_CLARIFY_V2: "shadow" })).toBe("shadow");
    expect(clarifyV2Mode({ CHAT_CLARIFY_V2: "on" })).toBe("on");
    expect(clarifyV2Mode({ CHAT_CLARIFY_V2: "yes" })).toBe("off");
  });
});

describe("no per-category logic in the decision code (decision 0283)", () => {
  it("keeps category names out of the engine sources", () => {
    const dir = join(import.meta.dirname, "..");
    const files = [
      join(dir, "chat", "next-step.ts"),
      ...readdirSync(join(dir, "clarification"))
        .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
        .filter((f) => ["ledger.ts", "ledger-events.ts", "facets.ts", "policy.ts"].includes(f))
        .map((f) => join(dir, "clarification", f)),
    ];
    const banned =
      /\b(bilgisayar|laptop|dizüstü|telefon|iphone|mutfak|parfüm|mobilya|koltuk|elbise|ayakkabı|kozmetik)\b/i;
    for (const file of files) {
      const code = readFileSync(file, "utf8")
        .split("\n")
        .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
        .join("\n");
      expect(banned.test(code), file).toBe(false);
    }
  });
});

describe("softAsk (decision 0308)", () => {
  const ask = (q: ClarifyQuestion) =>
    ({
      ask: true,
      source: "facet",
      facet: "use_case",
      turn: { action: "clarify", message: q.title, question: q },
      value: 0.5,
      friction: 0.1,
    }) as const;
  const q = question("use_case", "Oyun", "Film");
  const clarifyTurn = { action: "clarify", message: "Soru", question: q } as ModelTurn;

  it("arama yapilabilirse soru engellemez: tur aramaya doner, soru bekler", () => {
    const soft = softAsk(ask(q), clarifyTurn, request("televizyon"));
    expect(soft?.turn.action).toBe("search");
    expect(soft?.question.id).toBe("use_case");
  });
  it("modelin kritik dedigi soru, seceneksiz soru, gorsel ve secenek cevabi engelleyici kalir", () => {
    const critical = { ...q, importance: 0.95 };
    expect(softAsk(ask(critical), clarifyTurn, request("televizyon"))).toBeNull();
    expect(softAsk(ask({ ...q, options: [] }), clarifyTurn, request("televizyon"))).toBeNull();
    expect(
      softAsk(
        ask(q),
        clarifyTurn,
        request("televizyon", { input: { kind: "skip", questionId: "x" } }),
      ),
    ).toBeNull();
  });
  it("yonlendirici sorusu ve soru sorulmayan adim yumusatilmaz", () => {
    expect(
      softAsk({ ...ask(q), source: "director" }, clarifyTurn, request("televizyon")),
    ).toBeNull();
    expect(
      softAsk(
        { ask: false, reason: "no_candidate", turn: clarifyTurn },
        clarifyTurn,
        request("tv"),
      ),
    ).toBeNull();
  });
  it("modelin kendi arama turu korunur (niyet ve mesaj)", () => {
    const model = search("robot supurge");
    const soft = softAsk(ask(q), model, request("robot supurge"));
    expect(soft?.turn).toEqual(model);
  });
});

describe("skip and image questions (decision 0335)", () => {
  const q = question("use_case", "Oyun", "Film");
  const suggested = search("direksiyon seti", {
    suggestedQuestion: { facet: "use_case", question: { ...q, importance: 0.8 } },
  });

  it("never asks on a skip turn, even when the model starts a new topic with a suggestion", () => {
    const skip = request("x", { input: { kind: "skip", questionId: "use_case" } });
    const step = decideNextStep({ turn: suggested, request: skip, profile, ledger: none });
    expect(step.ask).toBe(false);
    expect(step.turn).toBe(suggested);
    const clarify = { action: "clarify", message: "Soru", question: q } as ModelTurn;
    const asked = request("x", {
      ...skip,
      messages: [
        { role: "user", kind: "text", text: "direksiyon seti" },
        { role: "user", kind: "skip", text: "(soruyu atladı)" },
      ],
    });
    const forced = decideNextStep({ turn: clarify, request: asked, profile, ledger: none });
    expect(forced.ask).toBe(false);
    expect(forced.turn.action).toBe("search");
  });

  it("does not let a skip or option answer open a new topic", () => {
    for (const kind of ["skip", "option"] as const) {
      const kept = keepTopicOnAnswer(suggested, kind, q);
      expect(kept.action === "search" && kept.intent).toMatchObject({
        reset: false,
        relation: "refine",
      });
    }
    expect(keepTopicOnAnswer(suggested, "text", q)).toBe(suggested);
    const relation = question("relation", CARRY_FILTERS_VALUE, FRESH_SEARCH_VALUE);
    const fresh = { ...relation, options: relation.options.map((o) => ({ ...o, value: o.label })) };
    expect(keepTopicOnAnswer(suggested, "option", fresh)).toBe(suggested);
  });

  it("shows results for an image search and leaves the suggestion optional", () => {
    const image = request("(görsel)", { image: { mimeType: "image/jpeg", dataBase64: "AA==" } });
    const step = decideNextStep({ turn: suggested, request: image, profile: null, ledger: none });
    expect(step.ask).toBe(true);
    expect(softAsk(step, suggested, image)?.turn.action).toBe("search");
    const clarify = { action: "clarify", message: "Soru", question: q } as ModelTurn;
    expect(softAsk(step, clarify, image)).toBeNull();
  });
});

describe("placeholder query after skip (decision 0349)", () => {
  const pending: ClarifyQuestion = {
    ...question("type", "Giyim", "Ev Eşyası", "Diğer"),
    options: [
      { label: "Ev Eşyası", value: "home", share: 0.3 },
      { label: "Giyim", value: "apparel", share: 0.5 },
      { label: "Diğer", value: "other", share: 0.2, any: true },
    ],
  };
  const turn = (query?: string, category?: string): ModelTurn =>
    ({
      action: "search",
      message: "Model",
      intent: { ...(query ? { query } : {}), ...(category ? { category } : {}) },
    }) as ModelTurn;
  const queryOf = (result: ModelTurn) => result.action === "search" && result.intent.query;

  it("uses the heaviest option instead of a placeholder", () => {
    const result = groundSkipQuery(turn("genel ürünler"), "skip", pending, null, null);
    expect(queryOf(result)).toBe("Giyim");
    expect(result.message).toContain("Giyim");
  });

  it("prefers the previous query, then what the user wrote", () => {
    const placeholder = turn("Ürünler");
    expect(queryOf(groundSkipQuery(placeholder, "skip", pending, "kazak", "hediye"))).toBe("kazak");
    expect(queryOf(groundSkipQuery(placeholder, "skip", pending, null, "hediye"))).toBe("hediye");
    expect(queryOf(groundSkipQuery(placeholder, "skip", pending, null, "bunu bul"))).toBe("Giyim");
  });

  it("searches instead of asking again after a skip", () => {
    const again: ModelTurn = { action: "clarify", message: "Yine soru", question: pending };
    const result = groundSkipQuery(again, "skip", pending, null, null);
    expect(result.action).toBe("search");
    expect(queryOf(result)).toBe("Giyim");
    expect(groundSkipQuery(again, "option", pending, null, null)).toBe(again);
  });

  it("drops placeholder words from the option label", () => {
    const labelled = { ...pending, options: [{ label: "Giyim ürünleri", value: "a" }] };
    expect(queryOf(groundSkipQuery(turn("ürünler"), "skip", labelled, null, null))).toBe("Giyim");
  });

  it("leaves concrete turns and other inputs alone", () => {
    for (const concrete of [turn("siyah ürünler"), turn("genel ürünler", "giyim")]) {
      expect(groundSkipQuery(concrete, "skip", pending, null, null)).toBe(concrete);
    }
    const placeholder = turn("genel ürünler");
    expect(groundSkipQuery(placeholder, "text", pending, null, null)).toBe(placeholder);
    const unchanged = turn();
    expect(groundSkipQuery(unchanged, "skip", pending, "kazak", null)).toBe(unchanged);
  });
});
