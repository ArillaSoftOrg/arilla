import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { recordProductDemand } from "./demand.ts";

const word = Date.now()
  .toString(36)
  .replace(/\d/g, (d) => "abcdefghij"[Number(d)] ?? "x");
const QUERY = `tost makinesi ${word}`;

const rows = () =>
  withOwnerClient(async (client) => {
    const r = await client.query(
      "SELECT request_count, status FROM product_demand WHERE query_key = $1",
      [QUERY],
    );
    return r.rows;
  });

describe("product_demand", () => {
  beforeAll(async () => {
    await withOwnerClient((client) =>
      client.query("DELETE FROM product_demand WHERE query_key = $1", [QUERY]),
    );
  });
  afterAll(async () => {
    await withOwnerClient((client) =>
      client.query("DELETE FROM product_demand WHERE query_key = $1", [QUERY]),
    );
  });

  it("counts a repeated search on one row, as the application role", async () => {
    const db = getTestDb();
    const env = { PRODUCT_DEMAND: "on" };
    expect(await recordProductDemand(db, QUERY, env)).toBe("recorded");
    expect(await recordProductDemand(db, QUERY.toUpperCase().replace(/I/g, "i"), env)).toBe(
      "recorded",
    );
    expect(await rows()).toEqual([{ request_count: 2, status: "pending" }]);
  });
});
