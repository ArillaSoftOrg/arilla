import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { getDiscoveryReserve } from "./get-discovery-reserve.ts";

describe("getDiscoveryReserve() - entegrasyon (gerçek Postgres)", () => {
  let db: Database;
  const suffix = Date.now();
  const slotDate = "2102-02-02";
  const ids: Record<string, number> = {};

  beforeAll(async () => {
    db = getTestDb();
    await withOwnerClient(async (client) => {
      const make = async (
        key: string,
        over: { stock?: number; price?: number; image?: string | null } = {},
      ) => {
        const image = over.image === undefined ? "https://img.example/x.jpg" : over.image;
        const r = await client.query(
          "INSERT INTO product (slug, title, primary_image_url, min_price, in_stock_count, offer_count) VALUES ($1,$2,$3,$4,$5,1) RETURNING id",
          [`rsv-${key}-${suffix}`, key, image, over.price ?? 10000, over.stock ?? 1],
        );
        ids[key] = Number(r.rows[0].id);
      };
      await make("cur-ok");
      await make("cur-shown");
      await make("cur-nostock", { stock: 0 });
      await make("cur-noimage", { image: null });
      await make("cur-noprice", { price: 0 });
      await make("org-ok");
      await make("org-shown");
      for (const key of ["cur-ok", "cur-shown", "cur-nostock", "cur-noimage", "cur-noprice"]) {
        await client.query("INSERT INTO public_find (product_id, source) VALUES ($1,'curated')", [
          ids[key],
        ]);
      }
      for (const key of ["org-ok", "org-shown"]) {
        await client.query(
          "INSERT INTO public_find (product_id, source, distinct_finder_count, found_label) VALUES ($1,'organic',5,'bu hafta')",
          [ids[key]],
        );
      }
      await client.query(
        "INSERT INTO discovery_slot (slot_date, position, product_id, source) VALUES ($1,1,$2,'curated'),($1,2,$3,'organic')",
        [slotDate, ids["cur-shown"], ids["org-shown"]],
      );
    });
  });

  afterAll(async () => {
    await withOwnerClient(async (client) => {
      const all = Object.values(ids);
      await client.query("DELETE FROM discovery_slot WHERE slot_date = $1", [slotDate]);
      await client.query("DELETE FROM public_find WHERE product_id = ANY($1)", [all]);
      await client.query("DELETE FROM product WHERE id = ANY($1)", [all]);
    });
  });

  it("yalnız uygun ve bugün gösterilmeyen ürünleri, kaynağını karıştırmadan verir", async () => {
    const reserve = await getDiscoveryReserve(db, slotDate);
    const mine = (items: { productId: number }[]) =>
      items.map((i) => i.productId).filter((id) => Object.values(ids).includes(id));
    expect(mine(reserve.curated)).toEqual([ids["cur-ok"]]);
    expect(mine(reserve.organic)).toEqual([ids["org-ok"]]);
    expect(reserve.curated.every((i) => i.source === "curated" && i.foundLabel === null)).toBe(
      true,
    );
    expect(reserve.organic.every((i) => i.source === "organic")).toBe(true);
    const all = [...reserve.curated, ...reserve.organic].map((i) => i.productId);
    expect(new Set(all).size).toBe(all.length);
  });

  it("limit 0 boş döner, üst sınırı aşmaz", async () => {
    expect(await getDiscoveryReserve(db, slotDate, 0)).toEqual({ curated: [], organic: [] });
    const r = await getDiscoveryReserve(db, slotDate, 1000);
    expect(r.curated.length).toBeLessThanOrEqual(14);
    expect(r.organic.length).toBeLessThanOrEqual(14);
  });
});
