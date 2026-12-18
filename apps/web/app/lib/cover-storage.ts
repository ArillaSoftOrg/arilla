import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, sep } from "node:path";
import { isProductionDeploy } from "@arilla/core/deploy-env";
import {
  createObjectStorage,
  type ObjectHead,
  type ObjectStorage,
  type PutObjectInput,
  readStorageConfig,
} from "@arilla/core/storage";

type Env = Readonly<Record<string, string | undefined>>;

/**
 * Yerel E2E için dosya tabanlı SAHTE nesne deposu (gerçek R2 anahtarı gerekmez). YALNIZ geliştirme
 * ortamında ve `TREND_COVER_FAKE_STORAGE_DIR` tanımlıyken açılır; `NODE_ENV=production` ya da üretim
 * dağıtımında değişken tanımlı olsa bile YOK SAYILIR (fail-closed). Adresler `https://fake-media.test/...`:
 * veritabanı kısıtı (https) sağlanır, test tarayıcısı bu adresi ağ katmanında karşılar.
 * Arıza enjeksiyonu: dizinde `.fail-put` dosyası varsa `put` hata verir.
 */
export function fakeStorageDir(env: Env = process.env): string | null {
  const dir = env.TREND_COVER_FAKE_STORAGE_DIR?.trim();
  if (!dir) return null;
  if (env.NODE_ENV === "production" || isProductionDeploy(env)) return null;
  return dir;
}

export const FAKE_MEDIA_ORIGIN = "https://fake-media.test";

function safePath(root: string, key: string): string {
  const full = normalize(join(root, key));
  if (!full.startsWith(root + sep)) throw new Error("geçersiz anahtar");
  return full;
}

export function createFakeStorage(root: string): ObjectStorage {
  return {
    async put(input: PutObjectInput) {
      if (statSafe(join(root, ".fail-put"))) throw new Error("sahte depo: yazma arızası");
      const path = safePath(root, input.key);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, input.body);
      writeFileSync(`${path}.type`, input.contentType);
    },
    async delete(key: string) {
      rmSync(safePath(root, key), { force: true });
      rmSync(`${safePath(root, key)}.type`, { force: true });
    },
    async head(key: string): Promise<ObjectHead | null> {
      const path = safePath(root, key);
      const stat = statSafe(path);
      if (!stat) return null;
      let type: string | undefined;
      try {
        type = readFileSync(`${path}.type`, "utf8");
      } catch {
        type = undefined;
      }
      return { size: stat.size, contentType: type };
    },
    async exists(key: string) {
      return statSafe(safePath(root, key)) !== null;
    },
    publicUrl(key: string) {
      return `${FAKE_MEDIA_ORIGIN}/${key}`;
    },
  };
}

function statSafe(path: string) {
  try {
    return statSync(path);
  } catch {
    return null;
  }
}

/** Kapak yükleme deposu: gerçek R2 (`readStorageConfig`, eksikse hata) ya da yalnız geliştirmede sahte. */
export function getCoverStorage(env: Env = process.env): ObjectStorage {
  const dir = fakeStorageDir(env);
  if (dir) return createFakeStorage(dir);
  return createObjectStorage(readStorageConfig());
}
