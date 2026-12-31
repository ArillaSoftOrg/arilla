import assert from "node:assert/strict";
import test from "node:test";
import { shouldPlayAnswerSound } from "../src/lib/answer-sound.ts";

const base = { outcome: "answered", aborted: false, focused: true, appState: "active" };

test("yeni yanıt başarıyla geldiğinde çalar", () => {
  assert.equal(shouldPlayAnswerSound(base), true);
});
test("hata ve zaman aşımında çalmaz", () => {
  assert.equal(shouldPlayAnswerSound({ ...base, outcome: "model_error" }), false);
  assert.equal(shouldPlayAnswerSound({ ...base, outcome: "timeout" }), false);
});
test("iptal edilmişse, odakta değilse ya da arka plandaysa çalmaz", () => {
  assert.equal(shouldPlayAnswerSound({ ...base, aborted: true }), false);
  assert.equal(shouldPlayAnswerSound({ ...base, focused: false }), false);
  assert.equal(shouldPlayAnswerSound({ ...base, appState: "background" }), false);
  assert.equal(shouldPlayAnswerSound({ ...base, appState: "inactive" }), false);
});
