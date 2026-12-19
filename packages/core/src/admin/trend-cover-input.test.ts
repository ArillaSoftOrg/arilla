import { describe, expect, it } from "vitest";
import {
  COVER_MAX_FILE_BYTES,
  COVER_MAX_REQUEST_BYTES,
  checkCoverDimensions,
  isTrendCoverUploadEnabled,
  parseCoverProvenance,
  parseFocalPoint,
} from "./trend-cover-input.ts";
import { TrendValidationError } from "./trends-admin.ts";

const up = { upload: true };
const bad = (raw: unknown, opts = up) =>
  expect(() => parseCoverProvenance(raw, opts)).toThrow(TrendValidationError);

describe("parseCoverProvenance", () => {
  it("özgün: not isteğe bağlı", () => {
    expect(parseCoverProvenance({ kind: "original" }, up)).toEqual({
      kind: "original",
      note: null,
      licenseRef: null,
      aiProvider: null,
      aiModel: null,
    });
  });
  it("lisanslı: kaynak notu ve hak referansı zorunlu", () => {
    bad({ kind: "licensed" });
    bad({ kind: "licensed", note: "Stok sitesi" });
    bad({ kind: "licensed", licenseRef: "LIC-1" });
    expect(
      parseCoverProvenance({ kind: "licensed", note: " Stok  sitesi ", licenseRef: "LIC-1" }, up),
    ).toMatchObject({ note: "Stok sitesi", licenseRef: "LIC-1" });
  });
  it("içerik üreticisi: üretici notu ve kullanım hakkı referansı zorunlu", () => {
    bad({ kind: "creator_supplied", note: "Ayşe" });
    bad({ kind: "creator_supplied", licenseRef: "yazılı izin" });
    expect(
      parseCoverProvenance({ kind: "creator_supplied", note: "Ayşe", licenseRef: "izin #4" }, up)
        .kind,
    ).toBe("creator_supplied");
  });
  it("yapay zekâ: sağlayıcı ve model birlikte zorunlu; hak referansı yok", () => {
    bad({ kind: "ai_generated" });
    bad({ kind: "ai_generated", aiProvider: "Google" });
    bad({ kind: "ai_generated", aiModel: "x" });
    bad({ kind: "ai_generated", aiProvider: "Google", aiModel: "x", licenseRef: "L" });
    expect(
      parseCoverProvenance({ kind: "ai_generated", aiProvider: "Google", aiModel: "imagen" }, up),
    ).toMatchObject({ aiProvider: "Google", aiModel: "imagen" });
  });
  it("sağlayıcı/model yalnız yapay zekâda", () => {
    bad({ kind: "original", aiProvider: "Google", aiModel: "x" });
  });
  it("legacy_url yüklemede yok; ayarda var ama not/hak taşımaz", () => {
    bad({ kind: "legacy_url" });
    expect(parseCoverProvenance({ kind: "legacy_url" }, { upload: false }).kind).toBe("legacy_url");
    bad({ kind: "legacy_url", note: "n" }, { upload: false });
  });
  it("tür yok/bilinmeyen, uzun metin ve kontrol karakteri reddedilir", () => {
    bad(null);
    bad({});
    bad({ kind: "merchant" });
    bad({ kind: "original", note: "x".repeat(301) });
    bad({ kind: "original", note: "a\u0000b" });
    bad({ kind: "licensed", note: "n", licenseRef: "x".repeat(201) });
  });
});

describe("parseFocalPoint", () => {
  it("boş = merkez; ikisi birlikte; 0–1; yuvarlama", () => {
    expect(parseFocalPoint(undefined, undefined)).toBeNull();
    expect(parseFocalPoint("", null)).toBeNull();
    expect(parseFocalPoint("0.25", 0.123456)).toEqual({ x: 0.25, y: 0.1235 });
    expect(parseFocalPoint(0, 1)).toEqual({ x: 0, y: 1 });
  });
  it("tek değer, aralık dışı, NaN reddedilir", () => {
    for (const [x, y] of [
      [0.5, undefined],
      [-0.01, 0.5],
      [0.5, 1.01],
      ["abc", 0.5],
      [Number.NaN, 0.5],
      [Number.POSITIVE_INFINITY, 0.5],
    ] as const) {
      expect(() => parseFocalPoint(x, y)).toThrow(TrendValidationError);
    }
  });
});

describe("checkCoverDimensions", () => {
  it("3:2 uyarısız; ±%2 içinde uyarısız; 4:3, 16:9, 1:1 uyarılı ama kabul", () => {
    expect(checkCoverDimensions(1800, 1200)).toEqual({ ok: true, ratioWarning: false });
    expect(checkCoverDimensions(1810, 1200)).toEqual({ ok: true, ratioWarning: false });
    expect(checkCoverDimensions(1600, 1200)).toEqual({ ok: true, ratioWarning: true });
    expect(checkCoverDimensions(2400, 1350)).toEqual({ ok: true, ratioWarning: true });
    expect(checkCoverDimensions(1200, 1200)).toEqual({ ok: true, ratioWarning: true });
  });
  it("çok küçük ve uç oranlar reddedilir", () => {
    expect(checkCoverDimensions(1199, 800).ok).toBe(false);
    expect(checkCoverDimensions(1200, 799).ok).toBe(false);
    expect(checkCoverDimensions(2400, 700).ok).toBe(false);
    expect(checkCoverDimensions(900, 2400).ok).toBe(false);
  });
});

describe("sınırlar ve bayrak", () => {
  it("dosya sınırı Caddy 6 MB'ın altında, çoklu parça payı bırakır", () => {
    expect(COVER_MAX_FILE_BYTES).toBeLessThan(COVER_MAX_REQUEST_BYTES);
    expect(COVER_MAX_REQUEST_BYTES).toBeLessThanOrEqual(6_000_000 - 500_000);
  });
  it("bayrak yalnız 'on' ile açılır (varsayılan kapalı)", () => {
    expect(isTrendCoverUploadEnabled({})).toBe(false);
    expect(isTrendCoverUploadEnabled({ TREND_COVER_UPLOAD: "true" })).toBe(false);
    expect(isTrendCoverUploadEnabled({ TREND_COVER_UPLOAD: "off" })).toBe(false);
    expect(isTrendCoverUploadEnabled({ TREND_COVER_UPLOAD: " on " })).toBe(true);
  });
});
