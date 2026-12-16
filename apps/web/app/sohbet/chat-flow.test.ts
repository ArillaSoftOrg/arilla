import { describe, expect, it } from "vitest";
import {
  addHiddenSoft,
  carriesSoftQuestion,
  HIDDEN_SOFT_MAX,
  hasPendingQuestion,
  parseHiddenSoft,
  softQuestionState,
} from "./chat-flow.ts";

const q = { id: "q" };
const soft = { role: "assistant", kind: "search", seq: 4, question: q };

describe("chat flow (soft question presentation)", () => {
  it("detects a search message that carries a pending question", () => {
    expect(carriesSoftQuestion(soft)).toBe(true);
    expect(carriesSoftQuestion({ ...soft, question: undefined })).toBe(false);
    expect(carriesSoftQuestion({ ...soft, kind: "clarify" })).toBe(false);
    expect(carriesSoftQuestion({ ...soft, role: "user" })).toBe(false);
  });

  it("is pending only while it is the last message, superseded afterwards", () => {
    expect(softQuestionState(soft, 4)).toBe("pending");
    expect(softQuestionState(soft, 6)).toBe("superseded");
    expect(softQuestionState({ ...soft, question: undefined }, 4)).toBeNull();
  });

  it("reports a pending question for blocking and soft questions on the last message", () => {
    expect(hasPendingQuestion(soft, 4)).toBe(true);
    expect(hasPendingQuestion({ role: "assistant", kind: "clarify", seq: 2 }, 2)).toBe(true);
    expect(hasPendingQuestion(soft, 6)).toBe(false);
    expect(hasPendingQuestion({ role: "assistant", kind: "search", seq: 2 }, 2)).toBe(false);
  });

  it("parses stored hidden marks defensively and bounds the list", () => {
    expect(parseHiddenSoft(null)).toEqual([]);
    expect(parseHiddenSoft("not json")).toEqual([]);
    expect(parseHiddenSoft('{"a":1}')).toEqual([]);
    expect(parseHiddenSoft('[2,4,-1,1.5,"x"]')).toEqual([2, 4]);
    let list: number[] = [];
    for (let i = 0; i < HIDDEN_SOFT_MAX + 5; i++) list = addHiddenSoft(list, i);
    expect(list).toHaveLength(HIDDEN_SOFT_MAX);
    expect(addHiddenSoft([2], 2)).toEqual([2]);
  });
});
