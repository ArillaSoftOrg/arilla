import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type AuditReportLike,
  classifyError,
  exitCodeFor,
  type IntegrityCounts,
  summarize,
} from "./trend-term-audit-lib.ts";

const integrity = (o: Partial<IntegrityCounts> = {}): IntegrityCounts => ({
  linkRoleKindMismatch: 0,
  multiplePrimary: 0,
  ownershipWithoutTrend: 0,
  linksToHiddenTerms: 0,
  ownedUncategorized: 0,
  linksTotal: 10,
  termsTotal: 14,
  ...o,
});
const report = (o: Partial<AuditReportLike> = {}): AuditReportLike => ({
  total: 5,
  unowned: { count: 3, drift: [] },
  owned: { count: 2, consistent: 2, expectedLosses: [], drift: [] },
  clean: true,
  ...o,
});

test("temiz: çıkış 0, yalnız sayılar", () => {
  const s = summarize(report(), integrity());
  assert.equal(s.ok, true);
  assert.equal(exitCodeFor(s), 0);
  assert.deepEqual(s.trends, { total: 5, owned: 2, unowned: 3 });
});

test("gerçek sapma (sahipsiz ya da sahipli): çıkış 1, kodlar ve kimlikler sayılır", () => {
  const s = summarize(
    report({
      clean: false,
      unowned: { count: 3, drift: [{ trendId: 9, codes: ["primary_mismatch"] }] },
      owned: {
        count: 2,
        consistent: 1,
        expectedLosses: [],
        drift: [{ trendId: 4, codes: ["category_projection_mismatch"] }],
      },
    }),
    integrity(),
  );
  assert.equal(exitCodeFor(s), 1);
  assert.deepEqual(s.drift.ids, [4, 9]);
  assert.deepEqual(s.drift.byCode, { category_projection_mismatch: 1, primary_mismatch: 1 });
});

test("beklenen temsil kaybı sapma sayılmaz: çıkış 0, kayıp kodları ayrı sayılır", () => {
  const s = summarize(
    report({
      owned: {
        count: 2,
        consistent: 2,
        expectedLosses: [
          { trendId: 1, codes: ["secondary_categories"] },
          { trendId: 2, codes: ["secondary_categories", "extra_themes"] },
        ],
        drift: [],
      },
    }),
    integrity(),
  );
  assert.equal(exitCodeFor(s), 0);
  assert.equal(s.expectedLosses.total, 2);
  assert.deepEqual(s.expectedLosses.byCode, { extra_themes: 1, secondary_categories: 2 });
  assert.equal(s.drift.total, 0);
});

test("bütünlük ihlali başarısız yapar; bilgi alanları (gizli terim, bilinçli kategorisiz) yapmaz", () => {
  assert.equal(exitCodeFor(summarize(report(), integrity({ multiplePrimary: 1 }))), 1);
  assert.equal(exitCodeFor(summarize(report(), integrity({ linkRoleKindMismatch: 2 }))), 1);
  assert.equal(exitCodeFor(summarize(report(), integrity({ ownershipWithoutTrend: 1 }))), 1);
  const info = summarize(report(), integrity({ linksToHiddenTerms: 4, ownedUncategorized: 3 }));
  assert.equal(exitCodeFor(info), 0);
  assert.equal(info.info.ownedUncategorized, 3);
});

test("kimlik listesi 50 ile sınırlı ve özet satır/başlık/slug taşımaz", () => {
  const many = Array.from({ length: 80 }, (_, i) => ({
    trendId: 100 - i,
    codes: ["themes_mismatch"],
  }));
  const s = summarize(report({ clean: false, unowned: { count: 80, drift: many } }), integrity());
  assert.equal(s.drift.ids.length, 50);
  assert.equal(s.drift.total, 80);
  const json = JSON.stringify(s);
  assert.doesNotMatch(json, /slug|title|başlık|email/);
});

test("hata sınıfları: bağlantı, şema, beklenmeyen; ileti taşınmaz", () => {
  const conn = Object.assign(new Error("connect ECONNREFUSED postgres://u:p@h/db"), {
    code: "ECONNREFUSED",
  });
  assert.deepEqual(classifyError(conn), { kind: "connection", code: "ECONNREFUSED" });
  assert.deepEqual(classifyError(Object.assign(new Error("x"), { code: "28P01" })), {
    kind: "connection",
    code: "28P01",
  });
  assert.deepEqual(classifyError(Object.assign(new Error("x"), { code: "42P01" })), {
    kind: "schema",
    code: "42P01",
  });
  assert.deepEqual(classifyError(Object.assign(new Error("x"), { code: "SCHEMA_MISSING" })), {
    kind: "schema",
    code: "SCHEMA_MISSING",
  });
  const wrapped = new Error("wrap", { cause: Object.assign(new Error("in"), { code: "42703" }) });
  assert.deepEqual(classifyError(wrapped), { kind: "schema", code: "42703" });
  assert.deepEqual(classifyError(new Error("boom")), { kind: "unexpected", code: null });
  assert.doesNotMatch(JSON.stringify(classifyError(conn)), /postgres:\/\//);
});
