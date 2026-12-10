/**
 * Karar 0270 (`CHAT_ANSWER_PRODUCT_REFS`): cevap, görülen turun snapshot'ından yazılır ve ürün
 * atıfları sunucuda kurulur. Gerçek yerel Postgres, sahte model; sayfa çizimi `loadTurnSearch` ile
 * taklit edilir (snapshot'ı yazan odur).
 */
import type { Database } from "@arilla/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import type { ResultFact } from "./answer.ts";
import { loadAnswerProductCards } from "./answer-refs.ts";
import type { ChatInterpreter, InterpretRequest } from "./interpreter.ts";
import { searchByIntent } from "./search-adapter.ts";
import {
  createConversation,
  loadConversation,
  processPendingTurnDetailed,
  submitUserMessage,
} from "./service.ts";
import { loadTurnSearch } from "./snapshot.ts";
import { type ChatViewTab, factSortFor } from "./view-tab.ts";

vi.mock("./search-adapter.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("./search-adapter.ts")>();
  return { ...original, searchByIntent: vi.fn(original.searchByIntent) };
});

process.env.CHAT_TURNS_PER_HOUR = "200";

const run = `ar${Date.now().toString(36)}`.replace(/[0-9]/g, "k");
const TAG = `zxq${run}`;
const USAGE = { inputTokens: 30, outputTokens: 20, thoughtTokens: 0, totalTokens: 50 };
const searchSpy = vi.mocked(searchByIntent);
let db: Database;
let user = 0;
let otherUser = 0;
let merchantId = 0;
const productIds: number[] = [];
const priceById = new Map<number, number>();

const FIXTURES: Array<[string, number]> = [
  ["lamba orta", 30_000],
  ["lamba pahali", 40_000],
  ["lamba ucuzca", 20_000],
  ["lamba enucuz", 10_000],
  ["sehpa kucuk", 50_000],
  ["sehpa buyuk", 70_000],
];

function scripted(steps: Array<unknown | ((request: InterpretRequest) => unknown)>) {
  const seen: InterpretRequest[] = [];
  const queue = [...steps];
  const interpreter: ChatInterpreter = {
    modelVersion: "test-model",
    async interpret(request, opts) {
      seen.push(request);
      opts?.onCall?.({ modelVersion: "test-model", httpStatus: 200, usage: USAGE });
      const next = queue.shift();
      const value = typeof next === "function" ? next(request) : next;
      return { value, usage: USAGE, modelVersion: "test-model" };
    },
  };
  return { interpreter, seen };
}

const search = (noun = "lamba") => ({
  action: "search",
  message: "Aşağıda arıyorum.",
  question: null,
  intent: { reset: false, clear: false, remove: [], query: `${TAG} ${noun}` },
  answer: null,
});

const paragraphFor = (fact: ResultFact, item = fact.id) => ({
  text: `${fact.title} ürünü ${fact.price_try} TL fiyatla listeleniyor.`,
  evidence: [
    { item, field: "title", quote: fact.title },
    { item, field: "price", quote: String(fact.price_try) },
  ],
});

const answer =
  (build: (facts: ResultFact[]) => unknown[]) =>
  (request: InterpretRequest): unknown => ({
    action: "answer",
    message: "Kısa özet.",
    question: null,
    intent: null,
    answer: { paragraphs: build([...(request.resultFacts ?? [])]) },
  });

const first = answer((facts) => [paragraphFor(facts[0] as ResultFact)]);

async function send(id: string, text: string, steps: unknown[], viewTab?: ChatViewTab) {
  const sent = await submitUserMessage(db, {
    userId: user,
    conversationId: id,
    request: { kind: "text", text },
    ...(viewTab ? { viewTab } : {}),
  });
  if (sent.status !== "queued") throw new Error(sent.status);
  const model = scripted(steps);
  const done = await processPendingTurnDetailed(db, {
    userId: user,
    conversationId: id,
    interpreter: model.interpreter,
  });
  if (done.result.status !== "answered") throw new Error(done.result.status);
  return model;
}

async function newConversation(noun = "lamba"): Promise<string> {
  const created = await createConversation(db, { userId: user, message: `${TAG} ${noun}` });
  if (created.status !== "created") throw new Error(created.status);
  const done = await processPendingTurnDetailed(db, {
    userId: user,
    conversationId: created.conversationId,
    interpreter: scripted([search(noun)]).interpreter,
  });
  if (done.result.status !== "answered") throw new Error(done.result.status);
  return created.conversationId;
}

const view = async (id: string) => {
  const loaded = await loadConversation(db, { userId: user, conversationId: id });
  if (!loaded) throw new Error("no conversation");
  return loaded;
};

/** Sayfanın son sonuç bloğunu çizmesi: snapshot'ı yazan yol. */
async function render(id: string, tab: ChatViewTab = "secilen") {
  const block = [...(await view(id)).messages]
    .reverse()
    .find((m) => m.role === "assistant" && m.kind === "search");
  if (!block || block.role !== "assistant" || block.kind !== "search" || !block.intent) {
    throw new Error("no search block");
  }
  const loaded = await loadTurnSearch(db, {
    conversationId: id,
    assistantSeq: block.seq,
    intent: block.intent,
    tab,
    sort: factSortFor(tab, true),
  });
  return { turnId: loaded.turnId, items: loaded.result.outcome.items };
}

async function lastAnswer(id: string) {
  const message = (await view(id)).messages.at(-1);
  if (!message || message.role !== "assistant" || message.kind !== "notice") {
    throw new Error("no answer");
  }
  return message;
}

const cardsFor = async (id: string, userId = user, conversationId = id) => {
  const message = await lastAnswer(id);
  if (!message.answerRefs) return [];
  const cards = await loadAnswerProductCards(db, {
    userId,
    conversationId,
    answers: [{ seq: message.seq, references: message.answerRefs }],
  });
  return cards.get(message.seq) ?? [];
};

beforeAll(async () => {
  db = getTestDb();
  await withOwnerClient(async (client) => {
    for (const label of ["a", "b"]) {
      const u = await client.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
        `ar-${label}-${run}@test.invalid`,
      ]);
      if (label === "a") user = Number(u.rows[0].id);
      else otherUser = Number(u.rows[0].id);
    }
    const m = await client.query(
      `INSERT INTO merchant (slug, name, domain, source_type, trust_score)
       VALUES ($1, 'Atif Magaza', $2, 'xml_feed', 80) RETURNING id`,
      [`ar-${run}`, `ar-${run}.test`],
    );
    merchantId = Number(m.rows[0].id);
    for (const [name, price] of FIXTURES) {
      const key = `${TAG}-${name.replace(" ", "-")}`;
      const p = await client.query(
        `INSERT INTO product (slug, title, min_price, primary_image_url, offer_count)
         VALUES ($1, $2, $3, $4, 1) RETURNING id`,
        [key, `${TAG} ${name}`, price, `https://img.test/${key}.jpg`],
      );
      const id = Number(p.rows[0].id);
      productIds.push(id);
      priceById.set(id, price);
      await client.query(
        `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price, in_stock)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
        [merchantId, id, key, `https://ar-${run}.test/${key}`, `${TAG} ${name}`, price],
      );
    }
  });
});

beforeEach(() => {
  vi.stubEnv("CHAT_DISCOVERY_ENABLED", "true");
  vi.stubEnv("CHAT_RESULT_ANSWER", "true");
  vi.stubEnv("CHAT_RESULT_ANSWER_USERS", String(user));
  vi.stubEnv("CHAT_TURN_V3", "true");
  vi.stubEnv("CHAT_UX_V2", "true");
  vi.stubEnv("CHAT_ANSWER_PRODUCT_REFS", "on");
});

afterEach(() => vi.unstubAllEnvs());

afterAll(async () => {
  await withOwnerClient(async (client) => {
    await client.query("DELETE FROM api_usage WHERE user_id = ANY($1)", [[user, otherUser]]);
    await client.query("DELETE FROM app_user WHERE id = ANY($1)", [[user, otherUser]]);
    await client.query("DELETE FROM offer WHERE product_id = ANY($1)", [productIds]);
    await client.query("DELETE FROM product WHERE id = ANY($1)", [productIds]);
    await client.query("DELETE FROM merchant WHERE id = $1", [merchantId]);
  });
});

describe("answer product references (decision 0270)", () => {
  it("facts come from the shown snapshot, without a new search, and map to real product ids", async () => {
    const id = await newConversation();
    const shown = await render(id);
    const top = shown.items[0];
    if (!top) throw new Error("empty");
    // Fiyat snapshot'tan SONRA değişir: cevap ve kart yine görülen fiyatı kullanmalı.
    await withOwnerClient((client) =>
      client.query("UPDATE product SET min_price = 99900 WHERE id = $1", [top.productId]),
    );
    try {
      searchSpy.mockClear();
      const { seen } = await send(id, "hangisi daha uygun?", [
        answer((facts) => [
          paragraphFor(facts[0] as ResultFact),
          paragraphFor(facts[1] as ResultFact),
        ]),
      ]);
      expect(searchSpy).not.toHaveBeenCalled();
      const facts = seen[0]?.resultFacts ?? [];
      expect(facts.map((f) => f.title)).toEqual(shown.items.map((item) => item.title));
      expect(facts[0]?.price_try).toBe((top.minPrice as number) / 100);

      const message = await lastAnswer(id);
      expect(message.answerRefs).toEqual({
        source: { turnId: shown.turnId, viewKey: "secilen:1" },
        refs: [
          { ref: "p1", productId: shown.items[0]?.productId, rank: 1 },
          { ref: "p2", productId: shown.items[1]?.productId, rank: 2 },
        ],
      });
      const cards = await cardsFor(id);
      expect(cards.map((c) => c.productId)).toEqual([
        shown.items[0]?.productId,
        shown.items[1]?.productId,
      ]);
      expect(cards[0]?.minPrice).toBe(top.minPrice);
    } finally {
      await withOwnerClient((client) =>
        client.query("UPDATE product SET min_price = $2 WHERE id = $1", [
          top.productId,
          priceById.get(top.productId),
        ]),
      );
    }
  });

  it("repeated citations of one product give one card, in snapshot order", async () => {
    const id = await newConversation();
    const shown = await render(id);
    await send(id, "farkları açıkla", [
      answer((facts) => [
        paragraphFor(facts[1] as ResultFact),
        paragraphFor(facts[0] as ResultFact),
        paragraphFor(facts[1] as ResultFact),
      ]),
    ]);
    expect((await cardsFor(id)).map((c) => c.productId)).toEqual(
      shown.items.slice(0, 2).map((item) => item.productId),
    );
  });

  it("invented references are rejected: bad paragraphs give no refs, model ids are ignored", async () => {
    const id = await newConversation();
    const shown = await render(id);
    await send(id, "farkları açıkla", [
      (request: InterpretRequest) => {
        const facts = request.resultFacts as ResultFact[];
        return {
          action: "answer",
          message: "Kısa özet.",
          question: null,
          intent: null,
          answer: {
            paragraphs: [
              paragraphFor(facts[0] as ResultFact),
              paragraphFor(facts[1] as ResultFact, "p8"),
            ],
            refs: [{ ref: "p1", productId: 999_999, rank: 1 }],
            source: { turnId: "00000000-0000-0000-0000-000000000000", viewKey: "secilen:1" },
          },
        };
      },
    ]);
    const message = await lastAnswer(id);
    expect(message.answerRefs).toEqual({
      source: { turnId: shown.turnId, viewKey: "secilen:1" },
      refs: [{ ref: "p1", productId: shown.items[0]?.productId, rank: 1 }],
    });

    await send(id, "farkları açıkla", [
      answer((facts) => [paragraphFor(facts[0] as ResultFact, "p7")]),
    ]);
    expect((await lastAnswer(id)).answerRefs).toBeUndefined();
  });

  it("another user, another conversation and tampered references get no cards", async () => {
    const id = await newConversation();
    await render(id);
    await send(id, "farkları açıkla", [first]);
    const other = await newConversation();
    expect(await cardsFor(id)).toHaveLength(1);
    expect(await cardsFor(id, otherUser)).toEqual([]);
    expect(await cardsFor(id, user, other)).toEqual([]);

    const message = await lastAnswer(id);
    const refs = message.answerRefs;
    if (!refs) throw new Error("no refs");
    const load = (seq: number, references: typeof refs) =>
      loadAnswerProductCards(db, {
        userId: user,
        conversationId: id,
        answers: [{ seq, references }],
      });
    const swapped = { ...refs, refs: refs.refs.map((r) => ({ ...r, productId: r.productId + 1 })) };
    expect((await load(message.seq, swapped)).size).toBe(0);
    // Cevaptan SONRAKİ bir tura ait snapshot kabul edilmez.
    expect((await load(1, refs)).size).toBe(0);
  });

  it("a follow-up binds to the block it was asked about and to the active tab", async () => {
    const id = await newConversation("lamba");
    const lamps = await render(id);
    await send(id, `${TAG} sehpa`, [search("sehpa")]);
    const tables = await render(id, "secilen");
    const tablesByPrice = await render(id, "firsat");
    expect(tables.turnId).not.toBe(lamps.turnId);

    await send(id, "farkları açıkla", [first], "firsat");
    const message = await lastAnswer(id);
    expect(message.answerRefs?.source).toEqual({
      turnId: tablesByPrice.turnId,
      viewKey: "firsat:1",
    });
    expect((await cardsFor(id))[0]?.productId).toBe(tablesByPrice.items[0]?.productId);
  });

  it("without a snapshot of that block the live answer is unchanged and has no cards", async () => {
    const id = await newConversation("lamba");
    await render(id);
    // Yeni blok çizilmedi: eski bloğun snapshot'ına bağlanılmaz.
    await send(id, `${TAG} sehpa`, [search("sehpa")]);
    searchSpy.mockClear();
    const { seen } = await send(id, "farkları açıkla", [first]);
    expect(searchSpy).toHaveBeenCalledTimes(1);
    expect(seen[0]?.resultFacts?.[0]?.title).toContain("sehpa");
    const message = await lastAnswer(id);
    expect(message.content).toContain("sehpa");
    expect(message.answerRefs).toBeUndefined();
  });

  it("a snapshot deleted after the answer removes the cards and keeps the text", async () => {
    const id = await newConversation();
    const shown = await render(id);
    await send(id, "farkları açıkla", [first]);
    const before = await lastAnswer(id);
    await withOwnerClient((client) =>
      client.query("DELETE FROM chat_turn_result WHERE turn_id = $1", [shown.turnId]),
    );
    expect(await cardsFor(id)).toEqual([]);
    expect((await lastAnswer(id)).content).toBe(before.content);
  });

  it("flag off: the search runs as before and nothing new is stored", async () => {
    vi.stubEnv("CHAT_ANSWER_PRODUCT_REFS", "");
    const id = await newConversation();
    await render(id);
    searchSpy.mockClear();
    await send(id, "farkları açıkla", [first]);
    expect(searchSpy).toHaveBeenCalledTimes(1);
    expect((await lastAnswer(id)).answerRefs).toBeUndefined();
    const stored = await withOwnerClient((client) =>
      client.query(
        `SELECT payload FROM chat_message WHERE conversation_id = $1 AND kind = 'notice'`,
        [id],
      ),
    );
    expect(Object.keys(stored.rows[0].payload.answer).sort()).toEqual([
      "facts",
      "paragraphs",
      "rejected",
      "validated",
    ]);
  });
});
