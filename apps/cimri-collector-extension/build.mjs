import { copyFile, mkdir } from "node:fs/promises";
import { build } from "esbuild";

await mkdir("dist", { recursive: true });
await build({
  entryPoints: { collect: "src/collect.ts" },
  outdir: "dist",
  bundle: true,
  format: "iife",
  target: "chrome120",
  legalComments: "none",
  logLevel: "info",
});
await copyFile("manifest.json", "dist/manifest.json");
