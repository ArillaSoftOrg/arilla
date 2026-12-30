/**
 * Yalıtım denetimi (karar 0322).
 *
 * 1) KALICI: harici SAĞLAYICI kodu (istemci, normalize, eşleşme, tipler) DB, Redis, kota, model, ortam
 *    değişkeni ya da `api_usage` bilmez. Sonuçların kalıcı kataloğa/veritabanına yazılmasının yolu yoktur.
 * 2) Faz C-2'de DARALTILDI (eskiden "hiçbir yerden çağrılmaz"): sağlayıcı katmanı VE Faz B'nin canlı-alışveriş modülleri
 *    (`live-service`, `live-budget`, `live-plan`, `live-config`) ve Faz C-1 modülleri (`live-title-fit`, `live-fit`,
 *    `live-adequacy`, `live-decision`) yalnız `chat/live-chat.ts` tarafından çağrılır (bayrak: `CHAT_LIVE_SEARCH`, varsayılan kapalı) ve paket
 *    dışına açılmıyor; yani sohbet/arama akışında ve üretimde hiçbir davranış değişmez. Ortak koruma akışı
 *    (`guard.ts`) bunun dışındadır: Gemini grounding (`service.ts`) onu zaten kullanır.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const webSearchDir = fileURLToPath(new URL("../", import.meta.url));
const repoRoot = fileURLToPath(new URL("../../../../../", import.meta.url));

const PRODUCTION_FILES = [
  "live-types.ts",
  "live-match.ts",
  "serpapi/client.ts",
  "serpapi/normalize.ts",
  "serpapi/provider.ts",
];

const read = (rel: string): string => readFileSync(join(webSearchDir, rel), "utf8");
const stripComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const importSpecifiers = (source: string): string[] =>
  [...source.matchAll(/^\s*(?:import|export)\b[^;]*?from\s+["']([^"']+)["']/gms)].map(
    (m) => m[1] as string,
  );

describe("harici sağlayıcı kodu yalıtılmıştır (kalıcı)", () => {
  for (const file of PRODUCTION_FILES) {
    it(`${file}: yalnız web-search içi göreli ve node:crypto içe aktarımları`, () => {
      const specifiers = importSpecifiers(read(file));
      for (const spec of specifiers) {
        const allowed =
          spec === "node:crypto" ||
          (spec.startsWith("./") && !spec.includes("..")) ||
          /^\.\.\/(live-types|live-match|merge|query|parse|url-safety)\.ts$/.test(spec);
        expect(allowed, `${file} -> ${spec}`).toBe(true);
      }
    });

    it(`${file}: ortam değişkeni, api_usage, Redis, DB ve model adı geçmez`, () => {
      expect(stripComments(read(file))).not.toMatch(
        /process\.env|apiUsage|api_usage|getRedis|drizzle|@arilla\/db|gemini/i,
      );
    });
  }
});

describe("canlı alışveriş modüllerinin tek tüketicisi sohbet canlı katmanıdır (Faz C-2)", () => {
  // Faz C-2: yalnız `chat/live-chat.ts` (ve testleri) bu modülleri içe aktarır. `service.ts`, arama sayfası ve
  // uygulamalar sağlayıcıya/orkestrasyona doğrudan DOKUNMAZ; sohbet katmanından geçerler.
  const ALLOWED_CONSUMERS = [
    ["chat", "live-chat.ts"],
    ["chat", "live-chat.test.ts"],
    ["chat", "live-chat.integration.test.ts"],
    ["chat", "live-exit.integration.test.ts"],
    // Karar 0342 (kapalı pilot): ikinci el ilan araması ve saf kuralları.
    ["chat", "live-secondhand.ts"],
    ["chat", "live-secondhand.test.ts"],
    ["web-search", "secondhand.ts"],
    // Karar 0344: yalniz test; sahte saglayici ve bellek ici butce kurar.
    ["chat", "need", "need.integration.test.ts"],
    // Karar 0356 (gölge mod): yalnız SAF Faz C-1 modüllerini (`live-title-fit`, `live-adequacy`, `live-decision`)
    // okur; sağlayıcıya, kotaya, kredi sayacına ve ağa dokunmaz. Sağlayıcı katmanı (serpapi/, live-service,
    // live-budget, live-plan, live-config) bu dosyalardan içe aktarılamaz: test aşağıda bunu ayrıca doğrular.
    ["external-discovery", "decide.ts"],
    ["external-discovery", "decide.test.ts"],
    ["external-discovery", "calibration.test.ts"],
    ["external-discovery", "evaluate.ts"],
    ["external-discovery", "identity.ts"],
    ["external-discovery", "shadow.ts"],
  ].map((parts) => join(repoRoot, "packages", "core", "src", ...parts));
  // Yalnız TEST: tarayıcı e2e'si sahte (fixture) sağlayıcıyı kendi sürecinde kurar; üretim kodu değildir.
  ALLOWED_CONSUMERS.push(join(repoRoot, "apps", "web", "e2e", "chat-live-cards.e2e.test.ts"));

  const INERT_NAMES = [
    "serpapi/",
    "live-types",
    "live-match",
    "live-config",
    "live-budget",
    "live-plan",
    "live-service",
    "live-title-fit",
    "live-fit",
    "live-adequacy",
    "live-decision",
    "live-test-helpers",
  ];
  const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\/]/g, (ch) => `\\${ch}`);
  const alternation = INERT_NAMES.map(escapeRe).join("|");
  const importsInert = new RegExp(
    `web-search/(?:${alternation})|from\\s+["']\\./(?:${alternation})`,
  );

  const collect = (dir: string, out: string[] = []): string[] => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (["node_modules", ".next", "dist", ".turbo", ".git"].includes(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) collect(full, out);
      else if (/\.(ts|tsx|mjs)$/.test(entry.name)) out.push(full);
    }
    return out;
  };

  it("dedektör çalışıyor: bu modüllere içe aktarmayı yakalar, ilgisiz içe aktarmayı yakalamaz", () => {
    expect(importsInert.test('import { a } from "../web-search/live-service.ts";')).toBe(true);
    expect(importsInert.test('import { a } from "./live-budget.ts";')).toBe(true);
    expect(importsInert.test('import { a } from "@x/core/web-search/serpapi/provider.ts";')).toBe(
      true,
    );
    expect(importsInert.test('import { a } from "./service.ts";')).toBe(false);
    expect(importsInert.test('import { a } from "./guard.ts";')).toBe(false);
  });

  it("web-search/index.ts bu modülleri dışa aktarmaz", () => {
    const index = read("index.ts");
    for (const name of INERT_NAMES) expect(index, name).not.toContain(name);
  });

  it("gölge mod (external-discovery) sağlayıcı/kota/kredi katmanını ASLA içe aktarmaz (karar 0356)", () => {
    const forbidden =
      /web-search\/(?:serpapi\/|live-service|live-budget|live-plan|live-config|live-test-helpers)/;
    const dir = join(repoRoot, "packages", "core", "src", "external-discovery");
    const files = readdirSync(dir).filter((name) => /\.ts$/.test(name));
    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
      const source = stripComments(readFileSync(join(dir, name), "utf8"));
      expect(forbidden.test(source), name).toBe(false);
      expect(/\bfetch\(|safeGet|runGuarded|searchLive|searchWeb\(/.test(source), name).toBe(false);
    }
  });

  it("sohbet canlı katmanı dışında bu modülleri içe aktaran dosya yok (arama sayfası, servis, uygulamalar dahil)", () => {
    const roots = [join(repoRoot, "packages"), join(repoRoot, "apps"), join(repoRoot, "services")];
    const offenders: string[] = [];
    for (const root of roots) {
      for (const file of collect(root)) {
        // Kendi aralarında (web-search/live-* ve serpapi/) içe aktarma serbesttir.
        const inOwnFamily =
          file.startsWith(join(webSearchDir, "serpapi")) ||
          (file.startsWith(webSearchDir) && /[\\/]live-[^\\/]+$/.test(file));
        if (inOwnFamily || file.endsWith("isolation.test.ts") || ALLOWED_CONSUMERS.includes(file)) {
          continue;
        }
        if (importsInert.test(readFileSync(file, "utf8"))) offenders.push(relative(repoRoot, file));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("canlı servis kalıcı katalog tablolarına yazmaz: tek insert hedefi api_usage, update/delete yok", () => {
    const source = stripComments(read("live-service.ts"));
    expect([...source.matchAll(/\.insert\(\s*(\w+)\s*\)/g)].map((m) => m[1])).toEqual(["apiUsage"]);
    expect(source).not.toMatch(/\.(update|delete)\(/);
  });
});
