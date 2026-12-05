import { describe, expect, it } from "vitest";
import {
  type ActionEnvelope,
  applyAction,
  type ChatAction,
  parseActionEnvelope,
  parseChatAction,
  validateAction,
} from "./actions.ts";
import type { SearchIntent } from "./contract.ts";
import { emptyIntent } from "./intent.ts";
import { classifyTurn } from "./router.ts";

const TURN = "11111111-2222-4333-8444-555555555555";

const intent: SearchIntent = {
  ...emptyIntent("laptop"),
  brand: "Lenovo",
  colors: ["siyah", "gri"],
  priceMax: 30000,
  attributes: { ram: "16 gb" },
};

const envelope = (action: ChatAction, stateVersion = 3): ActionEnvelope => ({
  action,
  label: "etiket",
  source: "deterministic",
  sourceTurnId: TURN,
  stateVersion,
});

const context = {
  intent,
  currentStateVersion: 3,
  snapshotProductIds: new Set([10, 11, 12]),
};

describe("parseChatAction", () => {
  it("accepts well-formed actions", () => {
    expect(parseChatAction({ kind: "set_price", minKurus: null, maxKurus: 2_500_000 })).toEqual({
      kind: "set_price",
      minKurus: null,
      maxKurus: 2_500_000,
    });
    expect(parseChatAction({ kind: "remove_filter", field: "colors", value: "siyah" })).toEqual({
      kind: "remove_filter",
      field: "colors",
      value: "siyah",
    });
    expect(parseChatAction({ kind: "compare", productIds: [10, 11, 12] })).toEqual({
      kind: "compare",
      productIds: [10, 11, 12],
    });
    expect(parseChatAction({ kind: "show_all" })).toEqual({ kind: "show_all" });
    expect(parseChatAction({ kind: "new_search", query: " parfüm " })).toEqual({
      kind: "new_search",
      query: "parfüm",
    });
  });

  it.each([
    [{ kind: "set_price", minKurus: 1.5, maxKurus: null }],
    [{ kind: "set_price", minKurus: -1, maxKurus: null }],
    [{ kind: "set_price", minKurus: null, maxKurus: null }],
    [{ kind: "set_price", minKurus: 500, maxKurus: 100 }],
    [{ kind: "set_price", minKurus: null, maxKurus: 10_000_000 * 100 + 1 }],
    [{ kind: "set_price", maxKurus: 100, extra: true }],
    [{ kind: "remove_filter", field: "query" }],
    [{ kind: "set_sort", sort: "best_deal" }],
    [{ kind: "compare", productIds: [10] }],
    [{ kind: "compare", productIds: [10, 10] }],
    [{ kind: "compare", productIds: [10, 11, 12, 13] }],
    [{ kind: "compare", productIds: [10, "11"] }],
    [{ kind: "similar_to", productId: 0 }],
    [{ kind: "new_search", query: "   " }],
    [{ kind: "drop_table" }],
    [null],
    ["set_price"],
  ])("rejects malformed input %j", (raw) => {
    expect(parseChatAction(raw)).toBeNull();
  });

  it("validates the envelope (label, source, turn id, version)", () => {
    const ok = {
      action: { kind: "show_all" },
      label: "Tüm sonuçları göster",
      source: "deterministic",
      sourceTurnId: TURN,
      stateVersion: 3,
    };
    expect(parseActionEnvelope(ok)?.label).toBe("Tüm sonuçları göster");
    expect(parseActionEnvelope({ ...ok, source: "model" })).toBeNull();
    expect(parseActionEnvelope({ ...ok, sourceTurnId: "x" })).toBeNull();
    expect(parseActionEnvelope({ ...ok, stateVersion: 0 })).toBeNull();
    expect(parseActionEnvelope({ ...ok, label: "" })).toBeNull();
    expect(parseActionEnvelope({ ...ok, extra: 1 })).toBeNull();
  });
});

describe("validateAction", () => {
  it("rejects stale state versions, except for an independent new search", () => {
    expect(validateAction(envelope({ kind: "set_sort", sort: "cheapest" }, 2), context)).toEqual({
      ok: false,
      reason: "stale",
    });
    expect(validateAction(envelope({ kind: "new_search", query: "parfüm" }, 2), context)).toEqual({
      ok: true,
    });
  });

  it("rejects product ids that are not in the source turn snapshot", () => {
    expect(validateAction(envelope({ kind: "compare", productIds: [10, 99] }), context)).toEqual({
      ok: false,
      reason: "unknown_product",
    });
    expect(
      validateAction(envelope({ kind: "similar_to", productId: 10 }), {
        ...context,
        snapshotProductIds: null,
      }),
    ).toEqual({ ok: false, reason: "unknown_product" });
    expect(validateAction(envelope({ kind: "compare", productIds: [10, 12] }), context)).toEqual({
      ok: true,
    });
  });

  it("rejects removing a filter that is not set", () => {
    expect(
      validateAction(envelope({ kind: "remove_filter", field: "size" }), context),
    ).toMatchObject({ ok: false, reason: "filter_not_set" });
    expect(
      validateAction(envelope({ kind: "remove_filter", field: "colors", value: "mavi" }), context),
    ).toMatchObject({ ok: false, reason: "filter_not_set" });
    expect(
      validateAction(envelope({ kind: "remove_filter", field: "colors", value: "gri" }), context),
    ).toEqual({ ok: true });
  });

  it("needs an intent for refinements", () => {
    expect(
      validateAction(envelope({ kind: "set_sort", sort: "cheapest" }), {
        ...context,
        intent: null,
      }),
    ).toEqual({ ok: false, reason: "no_intent" });
  });
});

describe("applyAction", () => {
  it("add_attribute (decision 0252) sets one soft attribute without touching the rest", () => {
    const before = structuredClone(intent);
    const next = applyAction(intent, {
      kind: "add_attribute",
      key: "connectivity",
      value: "kablosuz",
    });
    expect(next.kind === "search" && next.intent.attributes).toEqual({
      ...intent.attributes,
      connectivity: "kablosuz",
    });
    expect(next.kind === "search" && next.intent.brand).toBe(intent.brand);
    expect(intent).toEqual(before);
  });

  it("changes only the targeted field and never mutates the input", () => {
    const before = structuredClone(intent);
    const price = applyAction(intent, { kind: "set_price", minKurus: null, maxKurus: 2_550_099 });
    expect(price).toEqual({
      kind: "search",
      intent: { ...intent, priceMin: null, priceMax: 25500 },
    });
    const color = applyAction(intent, { kind: "remove_filter", field: "colors", value: "siyah" });
    expect(color.kind === "search" && color.intent.colors).toEqual(["gri"]);
    expect(color.kind === "search" && color.intent.brand).toBe("Lenovo");
    const attr = applyAction(intent, { kind: "remove_filter", field: "attribute", value: "ram" });
    expect(attr.kind === "search" && attr.intent.attributes).toEqual({});
    expect(intent).toEqual(before);
  });

  it("an independent new search carries no previous constraints", () => {
    expect(applyAction(intent, { kind: "new_search", query: "parfüm" })).toEqual({
      kind: "search",
      intent: emptyIntent("parfüm"),
    });
  });

  it("view and tool actions do not change the intent", () => {
    expect(applyAction(intent, { kind: "show_all" })).toEqual({ kind: "view", view: "show_all" });
    expect(applyAction(intent, { kind: "compare", productIds: [10, 11] })).toEqual({
      kind: "tool",
      tool: "compare",
      productIds: [10, 11],
    });
  });
});

describe("classifyTurn", () => {
  const ctx = { hasCurrentIntent: true, linkEnabled: true, answerEnabled: true };

  it("routes structured actions and view changes without a model call", () => {
    expect(
      classifyTurn({ kind: "action", action: { kind: "set_sort", sort: "cheapest" } }, ctx),
    ).toEqual({ route: "structured_action", needsModel: false, needsSearch: true });
    expect(classifyTurn({ kind: "action", action: { kind: "show_all" } }, ctx)).toEqual({
      route: "view_change",
      needsModel: false,
      needsSearch: false,
    });
    expect(
      classifyTurn({ kind: "action", action: { kind: "compare", productIds: [1, 2] } }, ctx),
    ).toEqual({ route: "structured_action", needsModel: false, needsSearch: false });
  });

  it("sends free text and clarification answers to the model", () => {
    expect(classifyTurn({ kind: "text", text: "oyun için laptop", hasImage: false }, ctx)).toEqual({
      route: "free_text",
      needsModel: true,
      needsSearch: true,
    });
    expect(classifyTurn({ kind: "skip" }, ctx).route).toBe("clarify_answer");
  });

  it("routes product links to the link pipeline only when enabled", () => {
    const text = "https://www.hepsiburada.com/urun-p-HBC0000 buna benzer";
    expect(classifyTurn({ kind: "text", text, hasImage: false }, ctx).route).toBe("link");
    expect(
      classifyTurn({ kind: "text", text, hasImage: false }, { ...ctx, linkEnabled: false }).route,
    ).toBe("free_text");
  });

  it("routes result questions to the product question path only with a current intent", () => {
    const text = "bunlardan hangisi daha hafif?";
    const asked = classifyTurn({ kind: "text", text, hasImage: false }, ctx);
    const noIntent = classifyTurn(
      { kind: "text", text, hasImage: false },
      { ...ctx, hasCurrentIntent: false },
    );
    expect(noIntent.route).toBe("free_text");
    expect(["product_question", "free_text"]).toContain(asked.route);
  });
});
