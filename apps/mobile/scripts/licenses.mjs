/** Doğrudan bağımlılıkların lisans metinlerini uygulama içi ekran için toplar: `npm run licenses`. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const { dependencies } = JSON.parse(read("package.json"));

const list = Object.keys(dependencies)
  .sort()
  .map((name) => {
    const dir = `node_modules/${name}/`;
    if (!existsSync(new URL(`${dir}package.json`, root))) throw new Error(`Kurulu değil: ${name}`);
    const { version, license } = JSON.parse(read(`${dir}package.json`));
    const file = readdirSync(new URL(dir, root)).find((f) => /^(licen[cs]e|copying)/i.test(f));
    const text = file
      ? read(dir + file)
          .replaceAll("\r\n", "\n")
          .trim()
      : "";
    return { name, version, license: license ?? "", text };
  });

writeFileSync(new URL("src/lib/licenses.json", root), `${JSON.stringify(list, null, 2)}\n`);
console.log(`${list.length} paket yazıldı.`);
