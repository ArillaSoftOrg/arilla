import assert from "node:assert/strict";
import test from "node:test";
import { requestKeys } from "../src/lib/request-key.ts";

test("same draft keeps its key, a changed or accepted draft gets a new one", () => {
  let n = 0;
  const keys = requestKeys(() => `k${++n}`);
  assert.equal(keys.for(["a", null]), "k1");
  assert.equal(keys.for(["a", null]), "k1");
  assert.equal(keys.for(["b", null]), "k2");
  keys.reset();
  assert.equal(keys.for(["b", null]), "k3");
});
