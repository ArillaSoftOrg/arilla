import assert from "node:assert/strict";
import { test } from "node:test";
import { createDatabase } from "./client.ts";

// Gercek `createDatabase` havuzu; baglanti hic kurulmaz (havuz tembeldir), yalniz `error` olayi
// yayilir. `pg` bosta baglanti koptugunda tam olarak bunu yapar.
const URL = "postgresql://arilla_app:gizli-parola@localhost:5432/arilla_client_test";

function captureErrors(): { lines: unknown[][]; restore: () => void } {
  const lines: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    lines.push(args);
  };
  return { lines, restore: () => (console.error = original) };
}

test("bosta baglanti hatasi sureci dusurmez ve kodla kaydedilir", () => {
  const db = createDatabase(URL);
  const pool = db.$client;
  const seen = captureErrors();
  try {
    const error = Object.assign(new Error("terminating connection due to administrator command"), {
      code: "57P01",
    });
    // Dinleyici olmasaydi EventEmitter bunu firlatirdi (yakalanmamis istisna).
    assert.doesNotThrow(() => pool.emit("error", error, undefined));
    assert.deepEqual(seen.lines, [["[veritabani] bosta baglanti hatasi", "57P01"]]);
  } finally {
    seen.restore();
  }
});

test("kayit baglanti adresini, parolayi ya da hata mesajini icermez", () => {
  const db = createDatabase(URL);
  const seen = captureErrors();
  try {
    const error = new Error("connect ECONNREFUSED 10.1.2.3:5432 gizli-parola");
    db.$client.emit("error", error, undefined);
    const text = JSON.stringify(seen.lines);
    assert.ok(!text.includes("gizli-parola"));
    assert.ok(!text.includes("10.1.2.3"));
    assert.ok(!text.includes("arilla_app"));
    assert.deepEqual(seen.lines, [["[veritabani] bosta baglanti hatasi", "Error"]]);
  } finally {
    seen.restore();
  }
});

test("havuzda tek dinleyici var; hata disaridan yutulmaz (etkin sorgu hatasi reddedilir)", async () => {
  const db = createDatabase("postgresql://arilla_app:x@127.0.0.1:1/yok");
  // Etkin baglanti hatasi dinleyiciye degil, cagiranin promise'ine gider.
  await assert.rejects(db.$client.query("select 1"));
  assert.equal(db.$client.listenerCount("error"), 1);
});
