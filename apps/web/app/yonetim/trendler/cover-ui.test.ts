import { describe, expect, it } from "vitest";
import {
  CENTER,
  checkFile,
  fieldRules,
  focalFromPointer,
  focalPosition,
  moveFocal,
  provenanceForSubmit,
  uploadErrorMessage,
  validateProvenance,
} from "./cover-ui.ts";

const f = (kind: string, extra: Record<string, string> = {}) =>
  ({ kind, note: "", licenseRef: "", aiProvider: "", aiModel: "", ...extra }) as Parameters<
    typeof validateProvenance
  >[0];

describe("kaynak türüne göre alanlar", () => {
  it("görünürlük ve zorunluluk", () => {
    expect(fieldRules("original")).toMatchObject({
      note: "optional",
      licenseRef: "hidden",
      aiProvider: "hidden",
    });
    expect(fieldRules("licensed")).toMatchObject({
      note: "required",
      licenseRef: "required",
      aiModel: "hidden",
    });
    expect(fieldRules("creator_supplied")).toMatchObject({
      note: "required",
      licenseRef: "required",
    });
    expect(fieldRules("ai_generated")).toMatchObject({
      aiProvider: "required",
      aiModel: "required",
      licenseRef: "hidden",
    });
    expect(fieldRules("")).toMatchObject({ note: "hidden" });
  });
  it("doğrulama çekirdekle aynı sonucu verir", () => {
    expect(validateProvenance(f(""), { upload: true })).toHaveLength(1);
    expect(validateProvenance(f("original"), { upload: true })).toEqual([]);
    expect(validateProvenance(f("licensed", { note: "Ajans" }), { upload: true })).toContain(
      "Hak/lisans referansı zorunlu.",
    );
    expect(validateProvenance(f("ai_generated", { aiProvider: "G" }), { upload: true })).toContain(
      "Yapay zekâ modeli zorunlu.",
    );
    expect(validateProvenance(f("legacy_url"), { upload: true })).toHaveLength(1);
    expect(validateProvenance(f("legacy_url"), { upload: false })).toEqual([]);
    expect(
      validateProvenance(f("original", { note: "x".repeat(301) }), { upload: true }),
    ).toHaveLength(1);
  });
  it("gizli alanlar gönderimde boşaltılır", () => {
    expect(
      provenanceForSubmit(
        f("original", { note: " n ", licenseRef: "L", aiProvider: "G", aiModel: "m" }),
      ),
    ).toEqual({
      kind: "original",
      note: "n",
      licenseRef: "",
      aiProvider: "",
      aiModel: "",
    });
  });
});

describe("checkFile", () => {
  const ok = { size: 1000, type: "image/jpeg" };
  it("hatalar", () => {
    expect(checkFile({ size: 0, type: "image/jpeg" }, null).error).toMatch(/boş/);
    expect(checkFile({ size: 5_000_001, type: "image/jpeg" }, { w: 1800, h: 1200 }).error).toMatch(
      /çok büyük/,
    );
    expect(checkFile({ size: 10, type: "image/svg+xml" }, { w: 1800, h: 1200 }).error).toMatch(
      /SVG/,
    );
    expect(checkFile(ok, null).error).toMatch(/okunamadı/);
    expect(checkFile(ok, { w: 900, h: 600 }).error).toMatch(/çok küçük/);
    expect(checkFile(ok, { w: 3000, h: 900 }).error).toMatch(/uç/);
  });
  it("3:2 temiz, farklı oran yalnız uyarı", () => {
    expect(checkFile(ok, { w: 1800, h: 1200 })).toEqual({ error: null, warning: null });
    expect(checkFile(ok, { w: 1600, h: 1200 }).warning).toMatch(/3:2/);
    expect(checkFile(ok, { w: 1600, h: 1200 }).error).toBeNull();
  });
});

describe("odak noktası", () => {
  it("işaretçi konumu 0–1'e sıkıştırılır", () => {
    const rect = { left: 100, top: 50, width: 200, height: 100 };
    expect(focalFromPointer(rect, 200, 100)).toEqual({ x: 0.5, y: 0.5 });
    expect(focalFromPointer(rect, 0, 1000)).toEqual({ x: 0, y: 1 });
    expect(focalFromPointer({ ...rect, width: 0 }, 1, 1)).toEqual(CENTER);
  });
  it("klavye: ok 1 puan, Shift 10 puan, sınırda durur, başka tuş yok sayılır", () => {
    expect(moveFocal(CENTER, "ArrowRight", false)).toEqual({ x: 0.51, y: 0.5 });
    expect(moveFocal(CENTER, "ArrowUp", true)).toEqual({ x: 0.5, y: 0.4 });
    expect(moveFocal({ x: 1, y: 0 }, "ArrowRight", true)).toEqual({ x: 1, y: 0 });
    expect(moveFocal(CENTER, "a", false)).toBeNull();
    expect(focalPosition({ x: 0.3, y: 0.6 })).toBe("30% 60%");
  });
});

describe("uploadErrorMessage", () => {
  it("kodlar Türkçe ileti olur; doğrulama iletisi aynen geçer", () => {
    expect(uploadErrorMessage(422, { error: "invalid", message: "Kaynak türü zorunlu." })).toBe(
      "Kaynak türü zorunlu.",
    );
    expect(uploadErrorMessage(409, { error: "conflict" })).toMatch(/değişti/);
    expect(uploadErrorMessage(403, { error: "fresh_login_required" })).toMatch(/yeniden giriş/);
    expect(uploadErrorMessage(413, { error: "too_large" })).toMatch(/5 MB/);
    expect(uploadErrorMessage(429, { error: "rate_limited" })).toMatch(/sınır/);
    expect(uploadErrorMessage(502, { error: "storage_unavailable" })).toMatch(/depoya/);
    expect(uploadErrorMessage(500, null)).toMatch(/Beklenmeyen/);
    expect(uploadErrorMessage(400, null)).toMatch(/tamamlanamadı/);
  });
});
