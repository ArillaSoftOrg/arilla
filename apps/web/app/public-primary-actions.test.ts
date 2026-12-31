import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Karar 0376: yesil `Button variant="primary"` public sayfalarda kullanilmaz; birincil eylem
 * `accent`tir. Yonetim paneli ve `/mobil/giris` bu gecisin disindadir.
 */
const root = fileURLToPath(new URL(".", import.meta.url));
const EXCLUDED = ["yonetim/", "mobil/giris/"];

const sources = readdirSync(root, { recursive: true, encoding: "utf8" })
  .map((file) => relative(root, join(root, file)).split(sep).join("/"))
  .filter((file) => file.endsWith(".tsx"))
  .filter((file) => !EXCLUDED.some((prefix) => file.startsWith(prefix)));

describe("public birincil eylemler", () => {
  it("yesil primary dugme kullanmaz", () => {
    expect(sources.length).toBeGreaterThan(0);
    const green = sources.filter((file) =>
      /variant=(\{[^}]*)?["']primary["']/.test(readFileSync(join(root, file), "utf8")),
    );
    expect(green).toEqual([]);
  });

  // Marka eylemi (dolu lime) secilmis bir listedir; yeni kullanim karar 0376'ya islenir.
  it("brand dugmeyi yalniz karardaki yerlerde kullanir", () => {
    const brand = sources.filter((file) =>
      /variant=(["']brand["']|\{[^}]*["']brand["'])/.test(readFileSync(join(root, file), "utf8")),
    );
    expect(brand.sort()).toEqual([
      "giris/credential-forms-client.tsx",
      "sohbet/chat-shell-parts.tsx",
    ]);
  });
});
