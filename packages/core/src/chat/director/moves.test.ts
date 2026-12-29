import { describe, expect, it } from "vitest";
import {
  DIRECTOR_MOVES_INSTRUCTIONS,
  GOAL_KINDS,
  isDirectorEnabled,
  parseMoves,
  researchMove,
  validateMoves,
  wantsEvaluation,
  withMoves,
} from "./moves.ts";

const CTX = {
  researchAvailable: true,
  action: "search",
  shownCount: 8,
  factsProvided: false,
} as const;

describe("director moves: bayrak", () => {
  it("kapalıyken ve listede olmayan kullanıcıda kapalı; genel açılış yok", () => {
    expect(isDirectorEnabled(1, {})).toBe(false);
    expect(isDirectorEnabled(1, { CHAT_DIRECTOR: "on" })).toBe(false);
    expect(isDirectorEnabled(1, { CHAT_DIRECTOR: "on", CHAT_DIRECTOR_USERS: "2,3" })).toBe(false);
    expect(isDirectorEnabled(1, { CHAT_DIRECTOR: "on", CHAT_DIRECTOR_USERS: "*" })).toBe(true);
    expect(isDirectorEnabled(1, { CHAT_DIRECTOR: "on", CHAT_DIRECTOR_USERS: "1" })).toBe(true);
    expect(isDirectorEnabled(1, { CHAT_DIRECTOR: "shadow", CHAT_DIRECTOR_USERS: "1" })).toBe(false);
  });
});

describe("director moves: şema ve istem", () => {
  it("şema `moves` alanını ekler, kaynağı değiştirmez", () => {
    const base = { type: "object", required: ["action"], properties: { action: {} } };
    const shaped = withMoves(base) as { required: string[]; properties: Record<string, unknown> };
    expect(shaped.required).toContain("moves");
    // Karar 0348: araştırma ve değerlendirme isteğe bağlı hamle değil, zorunlu amaçtan türer.
    expect(shaped.required).toContain("goal");
    expect(JSON.stringify(shaped.properties.moves)).not.toContain("research");
    expect(base.required).toEqual(["action"]);
  });

  it("istem yeni bir kelime/ürün/kategori listesi taşımaz; hamle adlarını sayar", () => {
    for (const kind of [...GOAL_KINDS, "ask", "search", "none"]) {
      expect(DIRECTOR_MOVES_INSTRUCTIONS).toContain(kind);
    }
    expect(DIRECTOR_MOVES_INSTRUCTIONS).not.toMatch(/powerbank|robot süpürge|televizyon/i);
  });
});

describe("director moves: ayrıştırma", () => {
  it("bozuk biçim boş döner, asla fırlatmaz", () => {
    expect(parseMoves(null)).toEqual([]);
    expect(parseMoves({ moves: "x" })).toEqual([]);
    expect(parseMoves({ moves: [1, null, { move: 5 }] })).toEqual([]);
  });

  it("bilinmeyen hamle atılır, uydurulmaz; gerekçe ve soru kırpılır", () => {
    const parsed = parseMoves({
      moves: [
        { move: "teleport", depth: null, reason: "x", question: "" },
        { move: "research", depth: "full", reason: "r".repeat(500), question: "q".repeat(900) },
      ],
    });
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.reason).toHaveLength(120);
    expect(parsed[0]?.question).toHaveLength(300);
  });
});

describe("director moves: yapısal doğrulama (negatif regresyon)", () => {
  const raw = (move: string, depth: "light" | "full" | null = null) =>
    parseMoves({ moves: [{ move, depth, reason: "t", question: "" }] });

  it("araştırma kullanılamıyorsa research hamlesi düşer; tur gitmez", () => {
    const v = validateMoves(raw("research", "full"), { ...CTX, researchAvailable: false });
    expect(v.moves).toEqual([]);
    expect(v.dropped).toEqual(["research_unavailable"]);
  });

  it("aynı turda soru soruluyorsa araştırma başlamaz (önce soru)", () => {
    const v = validateMoves(raw("research", "light"), { ...CTX, action: "clarify" });
    expect(researchMove(v.moves)).toBeNull();
    expect(v.dropped).toContain("research_after_ask");
  });

  it("derinliksiz research düşer (kapsam uydurulmaz)", () => {
    const v = validateMoves(raw("research", null), CTX);
    expect(v.dropped).toEqual(["research_without_depth"]);
  });

  it("odak, kapsamı ve planı taşır; odak yalnız araştırmada kalır (karar 0348)", () => {
    const move = {
      depth: null,
      reason: "t",
      question: "Acme Court benzerleri",
      focus: "alternatives",
      reference: " Acme  Court ",
      models: ["", 3],
      criteria: ["a", "b", "c", "d"],
      queries: ["q"],
    };
    const [research] = validateMoves(
      parseMoves({ moves: [{ ...move, move: "research" }] }),
      CTX,
    ).moves;
    expect(research).toMatchObject({
      depth: "full",
      focus: "alternatives",
      reference: "Acme Court",
      models: [],
      criteria: ["a", "b", "c"],
      queries: ["q"],
    });
    const evaluate = validateMoves(parseMoves({ moves: [{ ...move, move: "evaluate" }] }), CTX);
    expect(evaluate.moves).toEqual([{ move: "evaluate", reason: "t" }]);
    expect(wantsEvaluation(evaluate.moves)).toBe(true);
  });

  it.each([
    ["similar", "research"],
    ["compare", "research"],
    ["evidence", "research"],
    ["advice", "evaluate"],
    ["find", undefined],
    ["learn", undefined],
    ["chat", undefined],
  ])("amaç %s → %s", (kind, move) => {
    const goal = { kind, reason: "t", depth: null, question: "", reference: "Acme Court" };
    const [first] = parseMoves({ goal, moves: [] });
    expect(first?.move).toBe(move);
    if (move === "research") expect(first?.depth).toBe("full");
  });

  it("ürün gerçeği verilmeden answer_shown düşer", () => {
    expect(validateMoves(raw("answer_shown"), CTX).dropped).toEqual(["answer_without_evidence"]);
    const ok = validateMoves(raw("answer_shown"), {
      ...CTX,
      action: "answer",
      factsProvided: true,
    });
    expect(ok.moves.map((m) => m.move)).toEqual(["answer_shown"]);
  });

  it("uyumlu birden çok hamle aynı turda kalır; yinelenen hamle düşer", () => {
    const many = parseMoves({
      moves: [
        { move: "inform", depth: null, reason: "a", question: "" },
        { move: "search", depth: null, reason: "b", question: "" },
        { move: "search", depth: null, reason: "c", question: "" },
        { move: "compare", depth: null, reason: "d", question: "" },
      ],
    });
    const v = validateMoves(many, CTX);
    expect(v.moves.map((m) => m.move)).toEqual(["inform", "search", "compare"]);
    expect(v.dropped).toEqual(["duplicate"]);
  });

  it("dört hamle tavanı: fazlası düşer", () => {
    const five = parseMoves({
      moves: [
        { move: "inform", depth: null, reason: "a", question: "" },
        { move: "ask", depth: null, reason: "b", question: "" },
        { move: "search", depth: null, reason: "c", question: "" },
        { move: "compare", depth: null, reason: "d", question: "" },
        { move: "research", depth: "light", reason: "e", question: "" },
      ],
    });
    const v = validateMoves(five, { ...CTX, action: "search" });
    expect(v.moves).toHaveLength(4);
    expect(v.dropped).toEqual(["too_many"]);
  });

  it("`none` başka hamleyle birlikte atılır; tek başına kalır", () => {
    const both = parseMoves({
      moves: [
        { move: "none", depth: null, reason: "a", question: "" },
        { move: "inform", depth: null, reason: "b", question: "" },
      ],
    });
    expect(validateMoves(both, CTX).moves.map((m) => m.move)).toEqual(["inform"]);
    expect(validateMoves(raw("none"), CTX).moves.map((m) => m.move)).toEqual(["none"]);
  });

  it("research dışı hamlede depth/question taşınmaz", () => {
    const v = validateMoves(
      parseMoves({ moves: [{ move: "search", depth: "full", reason: "x", question: "gizli" }] }),
      CTX,
    );
    expect(v.moves[0]).toEqual({ move: "search", reason: "x" });
  });
});
