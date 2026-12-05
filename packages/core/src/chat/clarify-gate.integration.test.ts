/**
 * Netlestirme kapisi (plan F2) — gercek yerel Postgres, sahte model. Profil okuyucusu en yakin atayi
 * bulur; bayrak acikken kesin urunde modelin sorusu bastirilip aranir; kapaliyken tur degismez.
 */
import type { Database } from "@arilla/db";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { loadFacetProfile } from "./clarify-gate.ts";
import type { ChatInterpreter } from "./interpreter.ts";
import { createConversation, processPendingTurn } from "./service.ts";

process.env.CHAT_TURNS_PER_HOUR = "200";

const run = `cg${Date.now()
  .toString(36)
  .replace(/[0-9]/g, (d) => "abcdefghij"[Number(d)] ?? "x")}`;
let db: Database;
let userId = 0;
let categoryId = 0;
const USAGE = { inputTokens: 5, outputTokens: 5, thoughtTokens: 0, totalTokens: 10 };

const asking: ChatInterpreter = {
  modelVersion: "test-model",
  async interpret(_request, opts) {
    opts?.onCall?.({ modelVersion: "test-model", httpStatus: 200, usage: USAGE });
    return {
      value: {
        action: "clarify",
        message: "Hangi model?",
        question: {
          id: "model",
          title: "Hangi model?",
          options: [
            { label: "A", value: "a", description: "" },
            { label: "B", value: "b", description: "" },
          ],
        },
        intent: null,
      },
      usage: USAGE,
      modelVersion: "test-model",
    };
  },
};

beforeAll(async () => {
  db = getTestDb();
  await withOwnerClient(async (c) => {
    userId = Number(
      (
        await c.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
          `${run}@example.test`,
        ])
      ).rows[0].id,
    );
    categoryId = Number(
      (
        await c.query("INSERT INTO category (slug, name, path) VALUES ($1, $1, $1) RETURNING id", [
          run,
        ])
      ).rows[0].id,
    );
    await c.query(
      `INSERT INTO category_facet_profile (category_id, profile_version, product_count, sample_size,
         priced_share, price_p10, price_p25, price_p50, price_p75, price_p90)
       VALUES ($1, 1, 5000, 500, 1, 30000, 120000, 450000, 1480000, 3500000)`,
      [categoryId],
    );
  });
});

afterEach(() => {
  delete process.env.CHAT_CLARIFY_POLICY;
});

afterAll(async () => {
  await withOwnerClient(async (c) => {
    await c.query("DELETE FROM conversation WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM api_usage WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM app_user WHERE id = $1", [userId]);
    await c.query("DELETE FROM category_facet_profile WHERE category_id = $1", [categoryId]);
    await c.query("DELETE FROM category WHERE id = $1", [categoryId]);
  });
});

describe("clarify gate (plan F2)", () => {
  it("loads the profile of the closest ancestor category", async () => {
    const profile = await loadFacetProfile(db, `${run}/alt/yaprak`);
    expect(profile).toMatchObject({ productCount: 5000, priceP50: 450000 });
    expect(await loadFacetProfile(db, null)).toBeNull();
    expect(await loadFacetProfile(db, `${run}yok`)).toBeNull();
  });

  async function turnFor(text: string, interpreter: ChatInterpreter = asking) {
    const created = await createConversation(db, { userId, message: text });
    if (created.status !== "created") throw new Error(created.status);
    return processPendingTurn(db, {
      userId,
      conversationId: created.conversationId,
      interpreter,
    });
  }

  /** Plan F2 (C): arama turunda soru onerisi veren sahte model (ek cagri yok). */
  const suggesting = (query: string, brand: string | null = null): ChatInterpreter => ({
    modelVersion: "test-model",
    async interpret(_request, opts) {
      opts?.onCall?.({ modelVersion: "test-model", httpStatus: 200, usage: USAGE });
      return {
        value: {
          action: "search",
          message: "Arıyorum.",
          question: null,
          intent: { reset: false, remove: [], query, brand },
          suggested_question: {
            facet: "use_case",
            title: "Ne için kullanacaksın?",
            options: [
              { label: "Oyun", value: "oyun" },
              { label: "Ofis", value: "ofis" },
              { label: "Okul", value: "okul" },
              { label: "Tasarım", value: "tasarim" },
            ],
          },
        },
        usage: USAGE,
        modelVersion: "test-model",
      };
    },
  });

  it("asks the model's suggested use-case question on a broad search, with one call", async () => {
    process.env.CHAT_CLARIFY_POLICY = "on";
    const before = await withOwnerClient(async (c) =>
      Number(
        (await c.query("SELECT count(*) FROM api_usage WHERE user_id = $1", [userId])).rows[0]
          .count,
      ),
    );
    expect(
      await turnFor("dizüstü bilgisayar", suggesting("dizüstü bilgisayar")),
    ).toMatchObject({
      status: "answered",
      action: "clarify",
    });
    const after = await withOwnerClient(async (c) =>
      Number(
        (await c.query("SELECT count(*) FROM api_usage WHERE user_id = $1", [userId])).rows[0]
          .count,
      ),
    );
    expect(after - before).toBe(1);
  });

  it("ignores the suggestion for an exact product", async () => {
    process.env.CHAT_CLARIFY_POLICY = "on";
    expect(
      await turnFor(`${run} iphone 15 128 gb`, {
        ...suggesting("iphone 15 128 gb", "Apple"),
      }),
    ).toMatchObject({ status: "answered", action: "search" });
  });

  it("with the flag on, an exact product search is not interrupted by a model question", async () => {
    process.env.CHAT_CLARIFY_POLICY = "on";
    expect(await turnFor(`${run} ideapad 15iah8`)).toMatchObject({
      status: "answered",
      action: "search",
    });
  });

  it("with the flag off, the model turn is kept as is", async () => {
    expect(await turnFor(`${run} ideapad 15iah8`)).toMatchObject({
      status: "answered",
      action: "clarify",
    });
  });
});
