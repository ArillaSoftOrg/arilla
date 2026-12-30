/** Karar 0366: silinen sohbetin görsel hash/vektör türevleri; ortak veri ve maliyet kaydı korunur. */
import type { Database } from "@arilla/db";
import { beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { purgeChatImageDerivatives } from "./derivatives.ts";
import { deleteConversation } from "./manage.ts";

const run = `dv${Date.now().toString(36)}`;
let db: Database;
let owner = 0;

const one = <T = number>(sql: string, params: unknown[] = []): Promise<T> =>
  withOwnerClient(async (c) => Object.values((await c.query(sql, params)).rows[0] ?? {})[0] as T);

async function chat(): Promise<string> {
  return one<string>("INSERT INTO conversation (user_id, title) VALUES ($1, 'x') RETURNING id", [
    owner,
  ]);
}

/** Yükleme + (verilmezse) kendi vektörü. */
async function upload(sessionId: string, embeddingId?: number) {
  const id = Number(
    await one(
      `INSERT INTO image_upload (user_id, session_id, image_hash, has_face)
       VALUES ($1, $2, $3, FALSE) RETURNING id`,
      [owner, sessionId, `${run}-hash`],
    ),
  );
  const embedding =
    embeddingId ??
    Number(
      await one(
        `INSERT INTO embedding (target_type, target_id, kind, model_version, vector)
         VALUES ('query', $1, 'image', $2,
                 (SELECT ('[' || string_agg('0.1', ',') || ']')::vector FROM generate_series(1,
                    (SELECT atttypmod FROM pg_attribute
                      WHERE attrelid = 'embedding'::regclass AND attname = 'vector'))))
         RETURNING id`,
        [id, run],
      ),
    );
  await one("UPDATE image_upload SET embedding_id = $1, status = 'embedded' WHERE id = $2", [
    embedding,
    id,
  ]);
  return { id, embedding };
}

async function linkRequest(sessionId: string, embeddingId: number): Promise<string> {
  return one<string>(
    `INSERT INTO link_resolution_request (url_raw, session_id, user_id, image_embedding_id)
     VALUES ('https://example.test/urun', $1, $2, $3) RETURNING id`,
    [sessionId, owner, embeddingId],
  );
}

const mention = (conversationId: string, requestId: string) =>
  one(
    `INSERT INTO chat_message (conversation_id, seq, role, kind, content, payload)
     VALUES ($1, 1, 'assistant', 'notice', 'x', jsonb_build_object('link', jsonb_build_object('requestId', $2::text)))`,
    [conversationId, requestId],
  );

const hasUpload = async (id: number) =>
  Number(await one("SELECT count(*) FROM image_upload WHERE id = $1", [id])) === 1;
const hasEmbedding = async (id: number) =>
  Number(await one("SELECT count(*) FROM embedding WHERE id = $1", [id])) === 1;
const remove = (conversationId: string) =>
  deleteConversation(db, { userId: owner, conversationId });

beforeAll(async () => {
  db = getTestDb();
  owner = Number(
    await one("INSERT INTO app_user (email, display_name) VALUES ($1, 'T') RETURNING id", [
      `${run}@example.test`,
    ]),
  );
});

describe("silinen sohbetin görsel türevleri", () => {
  it("yalnız o sohbetin hash ve vektörü gider; maliyet kaydı kalır", async () => {
    const gone = await chat();
    const kept = await chat();
    const mine = await upload(`chat:${gone}`);
    const theirs = await upload(`chat:${kept}`);
    const plain = await upload(`oturum-${run}`);
    await one(
      `INSERT INTO api_usage (session_id, user_id, operation, units, cost_micros, cache_hit)
       VALUES ($1, $2, 'visual_search', 5, 7, FALSE) RETURNING id`,
      [`chat:${gone}`, owner],
    );

    expect(await remove(gone)).toBe(true);

    expect(await hasUpload(mine.id)).toBe(false);
    expect(await hasEmbedding(mine.embedding)).toBe(false);
    for (const other of [theirs, plain]) {
      expect(await hasUpload(other.id)).toBe(true);
      expect(await hasEmbedding(other.embedding)).toBe(true);
    }
    expect(
      Number(
        await one("SELECT sum(cost_micros) FROM api_usage WHERE session_id = $1", [`chat:${gone}`]),
      ),
    ).toBe(7);
  });

  it("başka yüklemenin paylaştığı vektör kalır ve ona devredilir", async () => {
    const gone = await chat();
    const kept = await chat();
    const creator = await upload(`chat:${gone}`);
    const sharer = await upload(`chat:${kept}`, creator.embedding);

    await remove(gone);

    expect(await hasUpload(creator.id)).toBe(false);
    expect(await hasEmbedding(creator.embedding)).toBe(true);
    expect(
      Number(await one("SELECT target_id FROM embedding WHERE id = $1", [creator.embedding])),
    ).toBe(sharer.id);

    await remove(kept);
    expect(await hasEmbedding(creator.embedding)).toBe(false);
  });

  it("başka sohbetin andığı link isteğinin görseli, o sohbet yaşadıkça kalır", async () => {
    const gone = await chat();
    const kept = await chat();
    const image = await upload(`chat:${gone}`);
    const request = await linkRequest(`chat:${gone}`, image.embedding);
    await mention(gone, request);
    await mention(kept, request);

    await remove(gone);
    expect(await hasUpload(image.id)).toBe(true);
    expect(await hasEmbedding(image.embedding)).toBe(true);

    await remove(kept);
    await purgeChatImageDerivatives(db);
    expect(await hasUpload(image.id)).toBe(false);
    expect(await hasEmbedding(image.embedding)).toBe(false);
    expect(
      await one("SELECT image_embedding_id FROM link_resolution_request WHERE id = $1", [request]),
    ).toBeNull();
  });

  it("silmeden SONRA yazan işçi sohbeti geri getiremez; artık türev süpürülür", async () => {
    const gone = await chat();
    const request = await one<string>(
      `INSERT INTO link_resolution_request (url_raw, session_id, user_id)
       VALUES ('https://example.test/gec', $1, $2) RETURNING id`,
      [`chat:${gone}`, owner],
    );
    await mention(gone, request);
    await remove(gone);

    // İşçinin yazdıkları (`reference_image.py`, `worker.py`): yükleme, vektör, istek durumu.
    const late = await upload(`chat:${gone}`);
    await one(
      "UPDATE link_resolution_request SET status = 'resolved', image_embedding_id = $1 WHERE id = $2",
      [late.embedding, request],
    );
    expect(Number(await one("SELECT count(*) FROM conversation WHERE id = $1", [gone]))).toBe(0);
    await expect(mention(gone, request)).rejects.toThrow(/foreign key/);

    await purgeChatImageDerivatives(db);
    expect(await hasUpload(late.id)).toBe(false);
    expect(await hasEmbedding(late.embedding)).toBe(false);
  });
});
