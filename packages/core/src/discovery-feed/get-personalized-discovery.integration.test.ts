/**
 * `/kesfet` "Senin için" (karar 0259): kullanıcının kendi rızalı etkinliğinden
 * ilgi kategorisi çıkarılır. Gerçek Postgres; işlem sonunda ROLLBACK.
 */
import type { Database } from "@arilla/db";
import { drizzle } from "drizzle-orm/node-postgres";
import { expect, it } from "vitest";
import { withOwnerClient } from "../test-db.ts";
import {
  getInterestCategoryIds,
  getPersonalizedDiscovery,
  listInterestCategories,
} from "./get-personalized-discovery.ts";

const DAY = "2026-12-07";

it("sinyal yoksa bos, bakilan/cikilan urun kategorisinden urun getirir, bakilani tekrar etmez", async () => {
  await withOwnerClient(async (client) => {
    await client.query("BEGIN");
    try {
      const key = `kp-${Date.now()}`;
      const merchant = await client.query(
        `INSERT INTO merchant (slug, name, domain, source_type)
         VALUES ($1, 'Kisisel test', $2, 'xml_feed') RETURNING id`,
        [key, `${key}.test`],
      );
      const merchantId = merchant.rows[0].id;
      const cats = await client.query(
        `INSERT INTO category (slug, name, path, is_discoverable)
         VALUES ($1,'KpA',$1,true), ($2,'KpB',$2,true), ($3,'KpHidden',$3,false) RETURNING id`,
        [`${key}-a`, `${key}-b`, `${key}-h`],
      );
      const [catA, catB, catHidden] = cats.rows.map((r) => Number(r.id));

      const makeProduct = async (tag: string, categoryId: number) => {
        const row = await client.query(
          `INSERT INTO product
            (slug,title,category_id,publication_state,primary_image_url,min_price,offer_count,
             source_merchant_id,source_external_id)
           VALUES ($1,$2,$3,'published','https://img.test/p.png',100,1,$4,$5) RETURNING id`,
          [`${key}-${tag}`, tag, categoryId, merchantId, tag],
        );
        const id = Number(row.rows[0].id);
        const offer = await client.query(
          `INSERT INTO offer
            (merchant_id,product_id,external_id,url,title_raw,current_price,in_stock,is_active)
           VALUES ($1,$2,$3,$4,$5,200,TRUE,TRUE) RETURNING id`,
          [merchantId, id, tag, `https://${key}.test/${tag}`, tag],
        );
        return { id, offerId: Number(offer.rows[0].id) };
      };
      const viewedA = await makeProduct("viewed-a", catA as number);
      const otherA = await makeProduct("other-a", catA as number);
      const exitedB = await makeProduct("exited-b", catB as number);
      const otherB = await makeProduct("other-b", catB as number);
      const hidden = await makeProduct("hidden", catHidden as number);

      const user = await client.query(`INSERT INTO app_user (email) VALUES ($1) RETURNING id`, [
        `${key}@test.invalid`,
      ]);
      const userId = Number(user.rows[0].id);
      const db = drizzle(client) as unknown as Database;

      // Sinyal yok -> bos.
      expect(await getPersonalizedDiscovery(db, userId, DAY, 12)).toEqual([]);

      await client.query(
        `INSERT INTO user_activity_event (user_id, kind, product_id) VALUES ($1,'product_viewed',$2)`,
        [userId, viewedA.id],
      );
      await client.query(
        `INSERT INTO user_activity_event (user_id, kind, product_id) VALUES ($1,'product_viewed',$2)`,
        [userId, hidden.id],
      );
      const click = await client.query(
        `INSERT INTO click (user_id, session_id, offer_id, channel) VALUES ($1,$2,$3,'web') RETURNING id`,
        [userId, `${key}-session`, exitedB.offerId],
      );
      // merchant_exit: product_id bos, yalnizca offer_id + click_id.
      await client.query(
        `INSERT INTO user_activity_event (user_id, kind, offer_id, click_id) VALUES ($1,'merchant_exit',$2,$3)`,
        [userId, exitedB.offerId, click.rows[0].id],
      );

      const interests = await getInterestCategoryIds(db, userId);
      expect(interests).toContain(catA);
      expect(interests).toContain(catB); // cikis urun uzerinden teklif ile bulunur
      expect(interests).not.toContain(catHidden); // is_discoverable=false hariç

      const items = await getPersonalizedDiscovery(db, userId, DAY, 12);
      const ids = items.map((item) => item.productId);
      expect(ids).toEqual(expect.arrayContaining([otherA.id, otherB.id]));
      expect(ids).not.toContain(viewedA.id);
      expect(ids).not.toContain(exitedB.id);
      expect(ids).not.toContain(hidden.id);
      expect(await getPersonalizedDiscovery(db, userId, DAY, 12)).toEqual(items); // ayni gun ayni sonuc

      // Karar 0350: hesap gecmisi yalnizca istenince sinyaldir; bakilan urun tekrar onerilmez.
      const other = await client.query(`INSERT INTO app_user (email) VALUES ($1) RETURNING id`, [
        `${key}-2@test.invalid`,
      ]);
      const historyUser = Number(other.rows[0].id);
      await client.query(
        `INSERT INTO product_view (user_id, session_id, product_id) VALUES ($1,'account',$2)`,
        [historyUser, viewedA.id],
      );
      const history = { includeHistory: true };
      expect(await getPersonalizedDiscovery(db, historyUser, DAY, 12)).toEqual([]);
      expect(await listInterestCategories(db, historyUser, history)).toEqual(["KpA"]);
      const fromHistory = await getPersonalizedDiscovery(db, historyUser, DAY, 12, history);
      expect(fromHistory.map((item) => item.productId)).toEqual([otherA.id]);
    } finally {
      await client.query("ROLLBACK");
    }
  });
});
