import { describe, expect, it } from "vitest";
import { readBodyLimited } from "./limited-body.ts";

const req = (body: string | Uint8Array, headers: Record<string, string> = {}) =>
  new Request("https://x.test/", { method: "POST", body: body as BodyInit, headers });

describe("readBodyLimited", () => {
  it("sınır içindeki gövdeyi okur", async () => {
    const out = await readBodyLimited(req("merhaba"), 100);
    expect(out?.toString()).toBe("merhaba");
  });
  it("tam sınırda kabul, bir fazlasında null", async () => {
    expect((await readBodyLimited(req(new Uint8Array(10)), 10))?.byteLength).toBe(10);
    expect(await readBodyLimited(req(new Uint8Array(11)), 10)).toBeNull();
  });
  it("beyan edilen Content-Length sınırı aşıyorsa gövdeyi okumadan null", async () => {
    expect(await readBodyLimited(req("a", { "content-length": "999" }), 10)).toBeNull();
  });
  it("Content-Length yalan söylese de akış sayılır", async () => {
    expect(
      await readBodyLimited(req(new Uint8Array(50), { "content-length": "1" }), 10),
    ).toBeNull();
  });
});
