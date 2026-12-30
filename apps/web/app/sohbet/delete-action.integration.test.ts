/**
 * Web sohbet silme eylemi (karar 0366): oturum ve sahiplik, gerçek yerel veritabanında.
 * Yalnızca yerel veritabanında çalışır (uzak adres görülürse durur).
 */
import { generateRawToken, hashToken } from "@arilla/core";
import { createDatabase, getDatabase } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ token: undefined as string | undefined }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "session" && state.token ? { name, value: state.token } : undefined,
    delete: () => undefined,
  }),
}));

import { deleteConversationAction } from "./delete-action.ts";

function assertLocal(name: string): string {
  const url = process.env[name];
  if (!url) throw new Error(`${name} tanımlı değil`);
  const host = new URL(url).hostname;
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
    throw new Error(`${name} yerel değil (${host}); bu test yalnızca yerel veritabanında çalışır.`);
  }
  return url;
}

type OwnerClient = ReturnType<typeof createDatabase>["$client"];
let ownerPool: OwnerClient;

const suffix = `del${Date.now()}`;
const ownerToken = generateRawToken();
const otherToken = generateRawToken();
let ownerId = 0;
let otherId = 0;
let chatId = "";

async function seedUser(name: string, token: string): Promise<number> {
  const user = await ownerPool.query(
    "INSERT INTO app_user (email, display_name) VALUES ($1, 'Test') RETURNING id",
    [`${name}-${suffix}@example.test`],
  );
  await ownerPool.query(
    `INSERT INTO session (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + interval '1 day')`,
    [user.rows[0].id, hashToken(token)],
  );
  return Number(user.rows[0].id);
}

const exists = async () =>
  (await ownerPool.query("SELECT 1 FROM conversation WHERE id = $1", [chatId])).rowCount === 1;

beforeAll(async () => {
  vi.stubEnv("PRODUCT_ACCESS", "open");
  ownerPool = createDatabase(assertLocal("DATABASE_URL_OWNER")).$client;
  getDatabase();
  ownerId = await seedUser("sahip", ownerToken);
  otherId = await seedUser("diger", otherToken);
  const conversation = await ownerPool.query(
    "INSERT INTO conversation (user_id, title) VALUES ($1, 'Test sohbeti') RETURNING id",
    [ownerId],
  );
  chatId = conversation.rows[0].id;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await ownerPool.query("DELETE FROM app_user WHERE id = ANY($1)", [[ownerId, otherId]]);
  await ownerPool.end();
});

describe("deleteConversationAction", () => {
  it("oturumsuz istek silmez", async () => {
    state.token = undefined;
    expect(await deleteConversationAction(chatId)).toEqual({ status: "unauthorized" });
    expect(await exists()).toBe(true);
  });

  it("başka kullanıcı silemez; olmayan sohbetle aynı yanıtı alır", async () => {
    state.token = otherToken;
    expect(await deleteConversationAction(chatId)).toEqual({ status: "not_found" });
    expect(await deleteConversationAction("33333333-3333-4333-8333-333333333333")).toEqual({
      status: "not_found",
    });
    expect(await exists()).toBe(true);
  });

  it("veritabanı hatası 'unavailable' döner ve sohbet kalır", async () => {
    state.token = ownerToken;
    const name = `block_${suffix}`;
    await ownerPool.query(`
      CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN IF OLD.user_id = ${ownerId} THEN RAISE EXCEPTION 'blocked'; END IF; RETURN OLD; END $$;
      CREATE TRIGGER ${name} BEFORE DELETE ON conversation FOR EACH ROW EXECUTE FUNCTION ${name}()`);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect(await deleteConversationAction(chatId)).toEqual({ status: "unavailable" });
      expect(await exists()).toBe(true);
    } finally {
      log.mockRestore();
      await ownerPool.query(`DROP TRIGGER ${name} ON conversation; DROP FUNCTION ${name}()`);
    }
  });

  it("sahibi siler; ikinci deneme 'not_found'", async () => {
    state.token = ownerToken;
    expect(await deleteConversationAction(chatId)).toEqual({ status: "deleted" });
    expect(await exists()).toBe(false);
    expect(await deleteConversationAction(chatId)).toEqual({ status: "not_found" });
  });
});
