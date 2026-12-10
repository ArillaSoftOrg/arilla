import { describe, expect, it } from "vitest";
import { parseAnswerReferences, referencedItems } from "./answer-refs.ts";
import type { ChatMessageView } from "./service.ts";
import { sanitizeMessagesForShare } from "./share.ts";
import type { SnapshotItem } from "./turn-store.ts";

const TURN = "11111111-1111-4111-8111-111111111111";
const source = { turnId: TURN, viewKey: "secilen:1" };
const paragraphs = [{ text: "x", evidence: [{ item: "p1", field: "title", quote: "a" }] }];
const ref = { ref: "p1", productId: 7, rank: 1 };
const stored = { paragraphs, validated: true, source, refs: [ref] };
const item = (productId: number, rank: number) =>
  ({ productId, rank, offerId: null, priceKurus: 1, currency: "TRY", card: {} }) as SnapshotItem;

describe("parseAnswerReferences", () => {
  it("reads a stored answer", () => {
    expect(parseAnswerReferences(stored)).toEqual({ source, refs: [ref] });
  });

  it.each([
    ["old answer without refs", { paragraphs, validated: true }],
    ["unvalidated answer", { ...stored, validated: false }],
    ["bad turn id", { ...stored, source: { ...source, turnId: "1; DROP" } }],
    ["bad view key", { ...stored, source: { ...source, viewKey: "x'--" } }],
    ["ref not cited by any paragraph", { ...stored, refs: [{ ...ref, ref: "p2" }] }],
    ["non-integer product id", { ...stored, refs: [{ ...ref, productId: "7" }] }],
    ["nothing", null],
  ])("returns null for %s", (_label, value) => {
    expect(parseAnswerReferences(value)).toBeNull();
  });
});

describe("referencedItems", () => {
  const items = [item(7, 1), item(8, 2), item(7, 3)];

  it("requires position, product id and rank to agree", () => {
    expect(referencedItems(items, [ref])).toEqual([items[0]]);
    expect(referencedItems(items, [{ ...ref, productId: 8 }])).toEqual([]);
    expect(referencedItems(items, [{ ...ref, rank: 2 }])).toEqual([]);
    expect(referencedItems(items, [{ ref: "p9", productId: 7, rank: 1 }])).toEqual([]);
  });

  it("keeps one card per product, in snapshot order", () => {
    const out = referencedItems(items, [
      { ref: "p3", productId: 7, rank: 3 },
      { ref: "p2", productId: 8, rank: 2 },
      ref,
    ]);
    expect(out.map((i) => i.productId)).toEqual([8, 7]);
  });
});

describe("shared conversation view", () => {
  it("does not carry answer references", () => {
    const message = {
      id: 1,
      seq: 4,
      role: "assistant",
      kind: "notice",
      content: "x",
      intent: null,
      source: "model",
      helpful: null,
      answerRefs: { source, refs: [ref] },
    } as ChatMessageView;
    expect(sanitizeMessagesForShare([message])[0]).not.toHaveProperty("answerRefs");
  });
});
