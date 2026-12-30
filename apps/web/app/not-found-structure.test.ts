import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const APP = dirname(fileURLToPath(import.meta.url));

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
}

/**
 * #717: Route Handler içinde `notFound()` 404 sayfasını ÇİZMEZ; yanıt gövdesi boş kalır.
 * Kullanıcıya dönen (insan okur) bir kök yol handler'ı `notFoundResponse` kullanmalı.
 * `/api/*` uçları makine okur; onlarda gövdesiz 404 kabul edilir.
 */
describe("404 yapısı (#717)", () => {
  const handlers = walk(APP).filter((f) => /\/route\.ts$/.test(f));

  it("API dışındaki Route Handler'lar notFound() çağırmaz", () => {
    const offenders = handlers
      .filter((f) => !relative(APP, f).startsWith("api/"))
      .filter((f) =>
        /import\s*\{[^}]*\bnotFound\b[^}]*\}\s*from\s*"next\/navigation"/.test(
          readFileSync(f, "utf8"),
        ),
      )
      .map((f) => relative(APP, f));
    expect(offenders).toEqual([]);
  });

  it("kök /[slug] handler'ı görünür 404 belgesi döner", () => {
    const src = readFileSync(join(APP, "[slug]", "route.ts"), "utf8");
    expect(src).toContain("notFoundResponse(");
  });

  it("kök ve yönetim 404 sayfaları var; eşleşmeyen /yonetim/* kabuğun içinde 404 olur", () => {
    const files = walk(APP).map((f) => relative(APP, f));
    expect(files).toContain("not-found.tsx");
    expect(files).toContain("yonetim/not-found.tsx");
    const rest = readFileSync(join(APP, "yonetim", "[...rest]", "page.tsx"), "utf8");
    expect(rest).toMatch(/notFound\(\)/);
  });
});
