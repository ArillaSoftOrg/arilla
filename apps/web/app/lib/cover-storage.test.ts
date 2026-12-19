import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createFakeStorage, fakeStorageDir } from "./cover-storage.ts";

describe("fakeStorageDir (fail-closed)", () => {
  it("yalnız geliştirmede ve değişken tanımlıyken açılır", () => {
    expect(fakeStorageDir({})).toBeNull();
    expect(
      fakeStorageDir({ TREND_COVER_FAKE_STORAGE_DIR: "/tmp/x", NODE_ENV: "development" }),
    ).toBe("/tmp/x");
  });
  it("üretimde değişken tanımlı olsa bile kapalı", () => {
    expect(
      fakeStorageDir({ TREND_COVER_FAKE_STORAGE_DIR: "/tmp/x", NODE_ENV: "production" }),
    ).toBeNull();
    expect(
      fakeStorageDir({ TREND_COVER_FAKE_STORAGE_DIR: "/tmp/x", DEPLOY_ENV: "production" }),
    ).toBeNull();
  });
});

describe("createFakeStorage", () => {
  it("put/head/exists/delete ve https adresi", async () => {
    const root = mkdtempSync(join(tmpdir(), "fake-media-"));
    const store = createFakeStorage(root);
    const key = "trends/t1/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.webp";
    expect(await store.head(key)).toBeNull();
    await store.put({ key, body: Buffer.from("x"), contentType: "image/webp" });
    expect(await store.head(key)).toEqual({ size: 1, contentType: "image/webp" });
    expect(store.publicUrl(key)).toBe(`https://fake-media.test/${key}`);
    await store.delete(key);
    expect(await store.exists(key)).toBe(false);
  });
  it("kök dışına çıkan anahtar reddedilir; .fail-put yazmayı bozar", async () => {
    const root = mkdtempSync(join(tmpdir(), "fake-media-"));
    const store = createFakeStorage(root);
    await expect(
      store.put({ key: "../kacis.webp", body: Buffer.from("x"), contentType: "image/webp" }),
    ).rejects.toThrow();
    writeFileSync(join(root, ".fail-put"), "");
    await expect(
      store.put({ key: "trends/t1/a.webp", body: Buffer.from("x"), contentType: "image/webp" }),
    ).rejects.toThrow(/arıza/);
  });
});
