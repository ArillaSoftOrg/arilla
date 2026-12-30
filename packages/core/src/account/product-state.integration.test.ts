import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { createAlert, deleteAlert } from "./alerts.ts";
import { getProductUserState } from "./product-state.ts";
import { removeSavedItem, saveItem } from "./saved-items.ts";

describe("getProductUserState (karar 0366)", () => {
  let db: Database;
  const suffix = `pstate-${Date.now().toString(36)}`;
  let userId = 0;
  let otherId = 0;
  let productId = 0;
  let merchantId = 0;

  beforeAll(async () => {
    db = getTestDb();
    await withOwnerClient(async (client) => {
      const user = async (label: string) => {
        const row = await client.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
          `${label}-${suffix}@example.test`,
        ]);
        return Number(row.rows[0].id);
      };
      userId = await user("a");
      otherId = await user("b");
      const prod = await client.query(
        "INSERT INTO product (slug, title) VALUES ($1, 'Durum Test') RETURNING id",
        [suffix],
      );
      productId = Number(prod.rows[0].id);
      const merchant = await client.query(
        `INSERT INTO merchant (slug, name, domain, source_type)
         VALUES ($1, 'Alarm Test Magaza', $2, 'xml_feed') RETURNING id`,
        [`e2-state-${suffix}`, `e2-state-${suffix}.test`],
      );
      merchantId = Number(merchant.rows[0].id);
      await client.query(
        `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price, in_stock)
         VALUES ($1, $2, $3, 'https://example.test/x', 'Teklif', 50000, TRUE)`,
        [merchantId, productId, `e2-state-${suffix}`],
      );
    });
  });

  afterAll(async () => {
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM saved_item WHERE product_id = $1", [productId]);
      await client.query("DELETE FROM alert WHERE product_id = $1", [productId]);
      await client.query("DELETE FROM app_user WHERE id = ANY($1)", [[userId, otherId]]);
      await client.query("DELETE FROM offer WHERE merchant_id = $1", [merchantId]);
      await client.query("DELETE FROM product WHERE id = $1", [productId]);
      await client.query("DELETE FROM merchant WHERE id = $1", [merchantId]);
    });
  });

  const empty = { saved: false, priceDropTargetKurus: null, restockAlert: false, sizeAlerts: [] };

  it("follows saves, alerts and removals of only that user", async () => {
    const read = (id: number) => getProductUserState(db, { userId: id, productId });
    expect(await read(userId)).toEqual(empty);

    await saveItem(db, { userId, productId });
    const drop = await createAlert(db, {
      userId,
      productId,
      kind: "price_drop",
      targetPrice: 9_900,
    });
    await createAlert(db, { userId, productId, kind: "size_restock", sizeNorm: "38" });
    await createAlert(db, { userId, productId, kind: "restock" });

    expect(await read(userId)).toEqual({
      saved: true,
      priceDropTargetKurus: 9_900,
      restockAlert: true,
      sizeAlerts: ["38"],
    });
    expect(await read(otherId)).toEqual(empty);

    await removeSavedItem(db, { userId, productId });
    await deleteAlert(db, { userId, alertId: drop.alertId });
    expect(await read(userId)).toMatchObject({ saved: false, priceDropTargetKurus: null });
  });

  it("does not report a triggered (inactive) alert as set", async () => {
    await withOwnerClient((client) =>
      client.query("UPDATE alert SET is_active = FALSE WHERE product_id = $1", [productId]),
    );
    expect(await getProductUserState(db, { userId, productId })).toEqual(empty);
  });
});
