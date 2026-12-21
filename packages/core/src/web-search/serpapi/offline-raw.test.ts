/**
 * Gerçek SerpApi ham yanıtlarıyla YEREL ve ÇEVRİMDIŞI doğrulama (karar 0321, Faz A).
 *
 * Gerçek yanıtlar repoya GİRMEZ (Google/mağaza verisi; kullanım hakkı doğrulanmadı). Bu test yalnızca
 * `SERPAPI_RAW_DIR` ortam değişkeni, ham kayıtların bulunduğu klasörü gösterirse çalışır; yoksa atlanır
 * (CI'da atlanır). Hiçbir ağ çağrısı yapmaz.
 *
 *   SERPAPI_RAW_DIR=D:\manicepte-shopping-prototype\results pnpm --filter @arilla/core exec vitest run \
 *     src/web-search/serpapi/offline-raw.test.ts
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { matchLiveOffer, sellerRelation } from "../live-match.ts";
import type { LiveListedOffer, LiveProduct } from "../live-types.ts";
import { parseImmersiveResults, parseShoppingResults } from "./normalize.ts";

const dir = process.env.SERPAPI_RAW_DIR;
const available = typeof dir === "string" && dir.length > 0 && existsSync(dir);

const load = (...parts: string[]): Record<string, unknown> =>
  JSON.parse(readFileSync(join(dir as string, ...parts), "utf8")) as Record<string, unknown>;

describe.skipIf(!available)("gerçek ham yanıtlar (yerel, çevrimdışı)", () => {
  const searchFiles = available
    ? readdirSync(dir as string)
        .filter((f) => /^0[1-6]-q-.*\.json$/.test(f))
        .sort()
    : [];
  const pages = searchFiles.map((file) => ({
    file,
    parsed: parseShoppingResults((load(file) as { body: unknown }).body),
  }));
  const allProducts = pages.flatMap((p) => p.parsed.products);
  const all = allProducts.flatMap((p) => p.offers);

  it("6 sorgu dosyası bulundu", () => {
    expect(searchFiles).toHaveLength(6);
  });

  it("her sayfada yalnız birebir aynı teklif düşer; aynı ürünün satıcı satırları teklif olarak KALIR", () => {
    for (const { file, parsed } of pages) {
      const dropped = Object.keys(parsed.stats.dropped);
      expect(
        dropped.every((k) => k === "duplicate_offer"),
        file,
      ).toBe(true);
      expect(parsed.stats.offers + (parsed.stats.dropped.duplicate_offer ?? 0), file).toBe(
        parsed.stats.received,
      );
      expect(parsed.stats.withImage, file).toBe(parsed.stats.offers);
      expect(parsed.stats.withHandle, file).toBe(parsed.stats.offers);
      const sum = parsed.products.reduce((n, p) => n + p.offers.length, 0);
      expect(sum, file).toBe(parsed.stats.offers);
    }
    // iPhone sorgusu: 27 satır -> 10 ürün, 26 teklif (yalnız 1 birebir tekrar)
    const iphone = pages.find((p) => /iPhone/.test(p.file));
    expect(iphone?.parsed.stats).toMatchObject({ received: 27, products: 10, offers: 26 });
    expect(allProducts.some((p) => p.offers.length >= 4)).toBe(true);
    for (const p of allProducts) {
      expect(p.offers.length).toBeGreaterThanOrEqual(1);
      expect(new Set(p.offers.map((o) => o.id)).size).toBe(p.offers.length);
      expect(p.id).toMatch(/^lp_/);
    }
    for (const o of all) {
      expect(o.title.length).toBeGreaterThan(1);
      expect(o.seller).not.toBeNull();
      expect(o.id).toMatch(/^lo_/);
    }
  });

  it("fiyatlar TRY ve tamsayı kuruş; geçersiz fiyat yok, en çok birkaç satır fiyatsız", () => {
    const invalid = all.filter((o) => o.price.status === "invalid");
    expect(invalid).toEqual([]);
    const missing = all.filter((o) => o.price.status === "missing");
    expect(missing.length).toBeLessThanOrEqual(2);
    for (const o of all) {
      const kurus = o.price.kurus;
      if (kurus !== null) expect(Number.isSafeInteger(kurus) && kurus > 0).toBe(true);
    }
  });

  it("ikinci el ve yakındaki mağaza etiketleri gerçek veride yakalanır", () => {
    expect(all.some((o) => o.secondHandCondition !== null)).toBe(true);
    expect(all.some((o) => o.nearbyStore)).toBe(true);
  });

  it("belirteç ve anahtar hiçbir seri hâlde yok", () => {
    const serialized = JSON.stringify(pages.map((p) => p.parsed));
    expect(serialized).not.toContain("page_token");
    expect(serialized).not.toContain("api_key");
  });

  /** Başlığı ve mağazası verilen LİSTE TEKLİFİ (ürünün satırlarından biri) ve ürünü. */
  const pick = (
    title: string,
    seller: string,
    fileHint: RegExp,
  ): { product: LiveProduct; listed: LiveListedOffer } => {
    const page = pages.find((p) => fileHint.test(p.file));
    for (const product of page?.parsed.products ?? []) {
      const listed = product.offers.find((o) => o.title === title && o.seller === seller);
      if (listed) return { product, listed };
    }
    throw new Error(`teklif bulunamadı: ${title} / ${seller}`);
  };

  it("tek kaynaklı gerçek çözümleme (FLO): mağaza ve fiyat eşleşir, doğrudan ürün adresi", () => {
    const { product, listed } = pick(
      "Puma Erkek Shuffle Downtown Og Ayakkabı",
      "FLO.com.tr",
      /sneaker/,
    );
    const set = parseImmersiveResults(
      (load("09-immersive-flo-single.json") as { body: unknown }).body,
      product.id,
      { wallMs: 0 },
    );
    const match = matchLiveOffer(listed, set);
    expect(match.status).toBe("exact");
    expect(match.resolved?.urlHost).toBe("flo.com.tr");
    expect(match.resolved?.url).toMatch(/^https:\/\/www\.flo\.com\.tr\/urun\//);
    expect(match.alternatives.length).toBeGreaterThanOrEqual(1);
    expect(match.alternatives.every((o) => o.url?.startsWith("https://"))).toBe(true);
  });

  it("çok kaynaklı gerçek çözümleme (Trendyol): eşleşir, fiyat farkı ayrı raporlanır", () => {
    const { product, listed } = pick("PUMA Caven III UNISEX Ayakkabı", "Trendyol", /sneaker/);
    const set = parseImmersiveResults(
      (load("10-immersive-puma-multi.json") as { body: unknown }).body,
      product.id,
      { wallMs: 0 },
    );
    expect(matchLiveOffer(listed, set).status).toBe("exact");
    const changed = matchLiveOffer(
      { ...listed, price: { kurus: 250_000, status: "listed", text: null } },
      set,
    );
    expect(changed.status).toBe("price_changed");
    expect(changed.priceDeltaKurus).toBe((changed.currentPriceKurus as number) - 250_000);
    expect(changed.resolved?.url).toMatch(/^https:\/\/www\.trendyol\.com\//);
  });

  it("iPhone 17 çözümlemesi: Apple satırı doğrudan ürün sayfasıdır (fiyat eşit ya da farklı olabilir)", () => {
    const { product, listed } = pick("Apple iPhone 17", "Apple", /iPhone/);
    const set = parseImmersiveResults(
      (load("08-immersive-iphone17.json") as { body: unknown }).body,
      product.id,
      { wallMs: 0 },
    );
    const match = matchLiveOffer(listed, set);
    expect(["exact", "price_changed"]).toContain(match.status);
    expect(match.resolved?.urlHost).toBe("apple.com");
  });

  it("canlı denemelerde kaydedilen çözümlemeler: adresler güvenli, izleme parametresi yok", () => {
    const liveDir = join(dir as string, "live");
    if (!existsSync(liveDir)) return;
    const files = readdirSync(liveDir).filter((f) => /immersive/.test(f));
    expect(files.length).toBeGreaterThan(0);
    let sawDirect = false;
    for (const file of files) {
      const body = (load("live", file) as { body: unknown }).body;
      const set = parseImmersiveResults(body, "lp_test" as never, { wallMs: 0 });
      for (const offer of set.offers) {
        if (offer.url === null) continue;
        sawDirect = true;
        expect(offer.url).toMatch(/^https:\/\//);
        expect(offer.url).not.toMatch(/[?&](utm_[a-z]+|srsltid|gclid|fbclid)=/);
        expect(offer.urlHost).not.toMatch(/google|gstatic/);
      }
    }
    expect(sawDirect).toBe(true);
  });

  it("gerçek mağaza adlarında YALNIZ aynı markanın yazım biçimleri ilişkilendirilir; benzer adlı başka satıcı ayrı kalır", () => {
    const names = new Set<string>();
    for (const o of all) if (o.seller) names.add(o.seller);
    for (const f of readdirSync(dir as string).filter((x) => /immersive/.test(x))) {
      const body = (load(f) as { body: unknown }).body;
      for (const o of parseImmersiveResults(body, "lp_test" as never, { wallMs: 0 }).offers) {
        names.add(o.seller);
      }
    }
    const list = [...names];
    expect(list.length).toBeGreaterThan(50);
    const root = (name: string) => name.toLowerCase().split(/[^p{L}p{N}]+/u)[0];
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i] as string;
        const b = list[j] as string;
        if (sellerRelation(a, b) !== null) expect(root(a), `${a} <-> ${b}`).toBe(root(b));
      }
    }
    // Eski "içerir" kuralının birleştireceği gerçek çiftler artık ayrı:
    for (const other of ["Troy Apple Premium Partner", "Gürgençler Apple Premium Reseller"]) {
      expect(names.has(other), other).toBe(true);
      expect(sellerRelation("Apple", other), other).toBeNull();
    }
  });
});
