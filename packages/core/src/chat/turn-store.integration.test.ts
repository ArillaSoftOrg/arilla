/**
 * Tur kaydi deposu (karar 0233) — gercek yerel Postgres. Fencing, devralma, checkpoint ve
 * snapshot eszamanliligi kurallari burada dogrulanir.
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import {
  acquireTurnLease,
  beginModelCall,
  checkpointIntent,
  claimSnapshot,
  claimViewSnapshot,
  completeSnapshot,
  completeViewSnapshot,
  ensureTurn,
  failSnapshot,
  latestTurnIdForUser,
  loadTurn,
  newViewClaimToken,
  readSnapshot,
  readTurnEvents,
  renewTurnLease,
  requestTurnCancel,
  type SnapshotData,
  supersedeOlderTurns,
  sweepTurns,
  transitionTurn,
  viewKeyOf,
} from "./turn-store.ts";

const run = `ts${Date.now().toString(36)}`;
let db: Database;
let userId = 0;
const conversations: string[] = [];

async function newConversation(): Promise<string> {
  return withOwnerClient(async (c) => {
    const r = await c.query(
      "INSERT INTO conversation (user_id, title) VALUES ($1, $2) RETURNING id",
      [userId, `${run} sohbet`],
    );
    const id = r.rows[0].id as string;
    conversations.push(id);
    return id;
  });
}

/** Kirayi zorla sure asimina dusurur (cokmus worker benzetimi). */
const expireLease = (turnId: string) =>
  withOwnerClient((c) =>
    c.query("UPDATE chat_turn SET lease_until = now() - interval '1 second' WHERE id = $1", [
      turnId,
    ]),
  );

const usageCount = (operation: string) =>
  withOwnerClient(async (c) => {
    const r = await c.query("SELECT count(*)::int AS n FROM api_usage WHERE operation = $1", [
      operation,
    ]);
    return r.rows[0].n as number;
  });

const snapshot = (n: number): SnapshotData => ({
  versions: { query_hash: "q", search_version: "test" },
  items: Array.from({ length: n }, (_, i) => ({
    productId: i + 1,
    offerId: i + 100,
    priceKurus: 1000 * (i + 1),
    currency: "TRY",
    rank: i + 1,
    card: {
      publicId: `p${i + 1}`,
      slug: `s${i + 1}`,
      title: `Ürün ${i + 1}`,
      primaryImageUrl: null,
      brandName: null,
      categoryPath: null,
      inStock: true,
      offerCount: 1,
      merchantName: "Mağaza",
      listPriceInflated: false,
      currentPercentile: null,
      merchantTrustScore: null,
    },
  })),
  total: n,
  totalKind: "exact",
  storeCount: 1,
  outcome: n > 0 ? "ok" : "no_results",
});

beforeAll(async () => {
  db = getTestDb();
  userId = await withOwnerClient(async (c) => {
    const r = await c.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
      `${run}@example.test`,
    ]);
    return Number(r.rows[0].id);
  });
});

afterAll(async () => {
  await withOwnerClient(async (c) => {
    await c.query("DELETE FROM conversation WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM api_usage WHERE operation LIKE $1", [`${run}%`]);
    await c.query("DELETE FROM app_user WHERE id = $1", [userId]);
  });
});

describe("chat turn store (decision 0233)", () => {
  it("creates one turn per user message, idempotently", async () => {
    const conv = await newConversation();
    const a = await ensureTurn(db, conv, 1);
    const b = await ensureTurn(db, conv, 1);
    expect(b.id).toBe(a.id);
    expect(a).toMatchObject({ state: "received", leaseEpoch: 0, lastEventSeq: 0, finished: false });
  });

  it("allows a single live lease; takeover bumps the epoch and fences the old owner", async () => {
    const turn = await ensureTurn(db, await newConversation(), 1);
    const first = await acquireTurnLease(db, turn.id, "w1", 60);
    expect(first?.epoch).toBe(1);
    expect(await acquireTurnLease(db, turn.id, "w2", 60)).toBeNull();

    await expireLease(turn.id);
    const second = await acquireTurnLease(db, turn.id, "w2", 60);
    expect(second?.epoch).toBe(2);
    if (!first || !second) throw new Error("lease");

    // Eski sahip artik hicbir sey yazamaz; olay da yazilmaz.
    expect(await transitionTurn(db, first, { state: "searching" }, { kind: "stage" })).toEqual({
      ok: false,
      reason: "lost",
    });
    expect(await renewTurnLease(db, first, 60)).toBe(false);
    expect(await readTurnEvents(db, turn.id, 0)).toHaveLength(0);

    const ok = await transitionTurn(
      db,
      second,
      { state: "searching" },
      { kind: "stage", payload: { stage: "searching" } },
    );
    expect(ok).toEqual({ ok: true, eventSeq: 1 });
  });

  it("assigns gapless, monotonic event sequence numbers atomically with the transition", async () => {
    const turn = await ensureTurn(db, await newConversation(), 1);
    const lease = await acquireTurnLease(db, turn.id, "w", 60);
    if (!lease) throw new Error("lease");
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        transitionTurn(db, lease, {}, { kind: "stage", payload: { i } }),
      ),
    );
    const seqs = results.map((r) => (r.ok ? r.eventSeq : -1)).sort((x, y) => (x ?? 0) - (y ?? 0));
    expect(seqs).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const events = await readTurnEvents(db, turn.id, 3);
    expect(events.map((e) => e.eventSeq)).toEqual([4, 5, 6, 7, 8]);
    expect((await loadTurn(db, turn.id))?.lastEventSeq).toBe(8);
  });

  it("finishing a turn clears the lease and blocks further writes", async () => {
    const turn = await ensureTurn(db, await newConversation(), 1);
    const lease = await acquireTurnLease(db, turn.id, "w", 60);
    if (!lease) throw new Error("lease");
    const done = await transitionTurn(
      db,
      lease,
      { state: "done", outcome: "ok" },
      { kind: "done" },
    );
    expect(done.ok).toBe(true);
    const row = await loadTurn(db, turn.id);
    expect(row).toMatchObject({ state: "done", outcome: "ok", finished: true, leaseUntil: null });
    expect((await transitionTurn(db, lease, { state: "searching" })).ok).toBe(false);
    expect(await acquireTurnLease(db, turn.id, "w2", 60)).toBeNull();
  });

  it("caps model calls per turn and reports cancellation before a call", async () => {
    const turn = await ensureTurn(db, await newConversation(), 1);
    const lease = await acquireTurnLease(db, turn.id, "w", 60);
    if (!lease) throw new Error("lease");
    expect(await beginModelCall(db, lease)).toBe("ok");
    expect(await beginModelCall(db, lease)).toBe("ok");
    expect(await beginModelCall(db, lease)).toBe("cap");
    expect((await loadTurn(db, turn.id))?.modelCalls).toBe(2);

    const other = await ensureTurn(db, await newConversation(), 1);
    const otherLease = await acquireTurnLease(db, other.id, "w", 60);
    if (!otherLease) throw new Error("lease");
    expect(await requestTurnCancel(db, other.id)).toBe(true);
    expect(await beginModelCall(db, otherLease)).toBe("cancelled");
  });

  it("checkpoints intent, usage and event in one transaction; a lost lease still records usage", async () => {
    const op = `${run}_turn`;
    const turn = await ensureTurn(db, await newConversation(), 1);
    const lease = await acquireTurnLease(db, turn.id, "w", 60);
    if (!lease) throw new Error("lease");
    const usage = [{ userId, operation: op, modelVersion: "test", units: 10, costMicros: 5 }];

    const saved = await checkpointIntent(db, lease, { query: "laptop" }, usage, {
      kind: "stage",
      payload: { stage: "searching" },
    });
    expect(saved.ok).toBe(true);
    expect(saved.usageId).not.toBeNull();
    const row = await loadTurn(db, turn.id);
    expect(row?.intent).toEqual({ query: "laptop" });
    expect(row?.state).toBe("routed");
    expect(await usageCount(op)).toBe(1);

    // Kira devralindiktan sonra gelen gec yanit: checkpoint yok, maliyet kaydi var.
    await expireLease(turn.id);
    const taken = await acquireTurnLease(db, turn.id, "w2", 60);
    expect(taken).not.toBeNull();
    const late = await checkpointIntent(db, lease, { query: "stale" }, usage, { kind: "stage" });
    expect(late.ok).toBe(false);
    expect(late.usageId).not.toBeNull();
    expect((await loadTurn(db, turn.id))?.intent).toEqual({ query: "laptop" });
    expect(await usageCount(op)).toBe(2);
    expect(await readTurnEvents(db, turn.id, 0)).toHaveLength(1);
  });

  it("lets exactly one concurrent claimant compute a snapshot", async () => {
    const turn = await ensureTurn(db, await newConversation(), 1);
    const lease = await acquireTurnLease(db, turn.id, "w", 60);
    if (!lease) throw new Error("lease");
    const key = viewKeyOf("secilen", 1);
    const claims = await Promise.all(
      Array.from({ length: 6 }, () => claimSnapshot(db, lease, key)),
    );
    // Ayni epoch tekrar talep ederse ayni talep doner (idempotent), baska satir olusmaz.
    expect(claims.every((c) => c === "claimed")).toBe(true);
    const rows = await withOwnerClient(
      async (c) =>
        (
          await c.query("SELECT count(*)::int AS n FROM chat_turn_result WHERE turn_id = $1", [
            turn.id,
          ])
        ).rows[0].n,
    );
    expect(rows).toBe(1);
    expect(await readSnapshot(db, turn.id, key)).toBeNull();
    expect(await completeSnapshot(db, lease, key, snapshot(3))).toBe(true);
    expect(await claimSnapshot(db, lease, key)).toBe("ready");
    const ready = await readSnapshot(db, turn.id, key);
    expect(ready?.items).toHaveLength(3);
    expect(ready?.outcome).toBe("ok");
    // Hazir snapshot ikinci kez yazilamaz (gecmis sessizce degismez).
    expect(await completeSnapshot(db, lease, key, snapshot(5))).toBe(false);
    expect((await readSnapshot(db, turn.id, key))?.items).toHaveLength(3);
  });

  it("fences snapshot completion: a stale owner cannot complete, the new owner reclaims", async () => {
    const turn = await ensureTurn(db, await newConversation(), 1);
    const old = await acquireTurnLease(db, turn.id, "w1", 60);
    if (!old) throw new Error("lease");
    const key = viewKeyOf("secilen", 1);
    expect(await claimSnapshot(db, old, key)).toBe("claimed");

    await expireLease(turn.id);
    const fresh = await acquireTurnLease(db, turn.id, "w2", 60);
    if (!fresh) throw new Error("lease");
    expect(await claimSnapshot(db, old, key)).toBe("lost");
    expect(await claimSnapshot(db, fresh, key)).toBe("claimed");
    expect(await completeSnapshot(db, old, key, snapshot(2))).toBe(false);
    expect(await completeSnapshot(db, fresh, key, snapshot(2))).toBe(true);
  });

  it("a failed snapshot can be reclaimed and completed", async () => {
    const turn = await ensureTurn(db, await newConversation(), 1);
    const lease = await acquireTurnLease(db, turn.id, "w", 60);
    if (!lease) throw new Error("lease");
    const key = viewKeyOf("firsat", 2);
    expect(await claimSnapshot(db, lease, key)).toBe("claimed");
    expect(await failSnapshot(db, lease, key)).toBe(true);
    expect(await readSnapshot(db, turn.id, key)).toBeNull();
    expect(await claimSnapshot(db, lease, key)).toBe("claimed");
    expect(await completeSnapshot(db, lease, key, snapshot(0))).toBe(true);
    expect((await readSnapshot(db, turn.id, key))?.outcome).toBe("no_results");
  });

  it("supersedes older open turns when a new user message arrives", async () => {
    const conv = await newConversation();
    const older = await ensureTurn(db, conv, 1);
    const lease = await acquireTurnLease(db, older.id, "w", 60);
    if (!lease) throw new Error("lease");
    await ensureTurn(db, conv, 3);
    expect(await supersedeOlderTurns(db, conv, 3)).toBe(1);
    expect(await loadTurn(db, older.id)).toMatchObject({ state: "superseded", finished: true });
    expect((await transitionTurn(db, lease, { state: "searching" })).ok).toBe(false);
  });

  it("sweeps orphaned turns and deletes events of old finished turns", async () => {
    const turn = await ensureTurn(db, await newConversation(), 1);
    const lease = await acquireTurnLease(db, turn.id, "w", 60);
    if (!lease) throw new Error("lease");
    await transitionTurn(db, lease, {}, { kind: "stage" });
    await withOwnerClient((c) =>
      c.query(
        "UPDATE chat_turn SET created_at = now() - interval '1 hour', lease_until = now() - interval '1 minute' WHERE id = $1",
        [turn.id],
      ),
    );
    const first = await sweepTurns(db, { orphanAfterMinutes: 10 });
    expect(first.orphansFailed).toBeGreaterThanOrEqual(1);
    expect(await loadTurn(db, turn.id)).toMatchObject({ state: "failed", outcome: "failed" });

    await withOwnerClient((c) =>
      c.query("UPDATE chat_turn SET finished_at = now() - interval '8 days' WHERE id = $1", [
        turn.id,
      ]),
    );
    await sweepTurns(db, { eventRetentionDays: 7 });
    expect(await readTurnEvents(db, turn.id, 0)).toHaveLength(0);
    // Tur ve snapshot dogruluk kaynagidir; olay silinse de tur kalir.
    expect(await loadTurn(db, turn.id)).not.toBeNull();
  });

  it("rejects malformed view keys and oversized event payloads before writing", async () => {
    expect(() => viewKeyOf("Bad Tab", 1)).toThrow();
    const turn = await ensureTurn(db, await newConversation(), 1);
    const lease = await acquireTurnLease(db, turn.id, "w", 60);
    if (!lease) throw new Error("lease");
    await expect(claimSnapshot(db, lease, "x y:1")).rejects.toThrow();
    await expect(
      transitionTurn(db, lease, {}, { kind: "block", payload: { big: "x".repeat(20_000) } }),
    ).rejects.toThrow();
    expect((await loadTurn(db, turn.id))?.lastEventSeq).toBe(0);
  });

  it("view claims after the turn: one computes, others wait, a stale claim is taken over", async () => {
    const turn = await ensureTurn(db, await newConversation(), 1);
    const lease = await acquireTurnLease(db, turn.id, "w", 60);
    if (!lease) throw new Error("lease");
    await transitionTurn(db, lease, { state: "done", outcome: "ok" });
    const key = viewKeyOf("firsat", 1);
    const a = newViewClaimToken();
    const b = newViewClaimToken();
    expect(a).toBeGreaterThanOrEqual(2 ** 40);
    expect(a).not.toBe(b);

    const claims = await Promise.all([
      claimViewSnapshot(db, turn.id, key, a),
      claimViewSnapshot(db, turn.id, key, b),
    ]);
    expect([...claims].sort()).toEqual(["busy", "claimed"]);
    const winner = claims[0] === "claimed" ? a : b;
    const loser = winner === a ? b : a;
    // Kaybeden tamamlayamaz; kazanan tamamlar; gecmis degismez.
    expect(await completeViewSnapshot(db, turn.id, key, loser, snapshot(4))).toBe(false);
    expect(await completeViewSnapshot(db, turn.id, key, winner, snapshot(2))).toBe(true);
    expect(await claimViewSnapshot(db, turn.id, key, loser)).toBe("ready");
    expect((await readSnapshot(db, turn.id, key))?.items).toHaveLength(2);

    // Bayat talep: sure dolunca devralinir, eski talep sahibi artik tamamlayamaz.
    const key2 = viewKeyOf("eslesme", 1);
    expect(await claimViewSnapshot(db, turn.id, key2, a)).toBe("claimed");
    expect(await claimViewSnapshot(db, turn.id, key2, b)).toBe("busy");
    await withOwnerClient((c) =>
      c.query(
        "UPDATE chat_turn_result SET claimed_at = now() - interval '5 minutes' WHERE turn_id = $1 AND view_key = $2",
        [turn.id, key2],
      ),
    );
    expect(await claimViewSnapshot(db, turn.id, key2, b)).toBe("claimed");
    expect(await completeViewSnapshot(db, turn.id, key2, a, snapshot(1))).toBe(false);
    expect(await completeViewSnapshot(db, turn.id, key2, b, snapshot(1))).toBe(true);
  });
});

describe("turn event stream source (plan F5, decision 0247)", () => {
  it("finds the owner's turn by user message seq and resumes events without loss", async () => {
    const conv = await newConversation();
    const first = await ensureTurn(db, conv, 1);
    const second = await ensureTurn(db, conv, 3);
    expect(await latestTurnIdForUser(db, { userId, conversationId: conv })).toBe(second.id);
    expect(await latestTurnIdForUser(db, { userId, conversationId: conv, userMessageSeq: 1 })).toBe(
      first.id,
    );
    expect(
      await latestTurnIdForUser(db, { userId, conversationId: conv, userMessageSeq: 5 }),
    ).toBeNull();
    // Baskasinin kimligiyle hicbir tur gorunmez.
    expect(
      await latestTurnIdForUser(db, { userId: userId + 99_999, conversationId: conv }),
    ).toBeNull();

    const lease = await acquireTurnLease(db, second.id, "w", 60);
    if (!lease) throw new Error("no lease");
    for (const stage of ["interpreted", "searching", "composing"]) {
      await transitionTurn(db, lease, {}, { kind: "stage", payload: { stage } });
    }
    // Istemci ilk olayi aldiktan sonra koptu (Last-Event-ID = 1): kalan olaylar sirayla gelir.
    const resumed = await readTurnEvents(db, second.id, 1);
    expect(resumed.map((e) => e.eventSeq)).toEqual([2, 3]);
    expect(resumed.map((e) => e.payload.stage)).toEqual(["searching", "composing"]);
  });
});
