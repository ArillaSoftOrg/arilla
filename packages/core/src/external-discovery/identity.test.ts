import { describe, expect, it } from "vitest";
import {
  assessIdentity,
  assessLinkIdentity,
  deriveWantedIdentity,
  judgeItemIdentity,
  modelTokens,
} from "./identity.ts";
import { IDENTITY_SCENARIOS, type IdentityScenario } from "./identity-scenarios.ts";

function run(s: IdentityScenario) {
  if (s.source === "link" && s.linkLists) return assessLinkIdentity(s.linkLists);
  const wanted =
    s.source === "photo"
      ? deriveWantedIdentity({ origin: "photo", exactQuery: s.request, brand: s.brand ?? null })
      : s.source === "text"
        ? deriveWantedIdentity({ origin: "text", query: s.request, brand: s.brand ?? null })
        : deriveWantedIdentity({
            origin: "link",
            title: s.request,
            brand: s.brand ?? null,
            gtin: s.gtin ?? null,
          });
  if (wanted === null) return "not_wanted" as const;
  return assessIdentity(wanted, s.catalog);
}

describe("kimlik eşleşmesi senaryoları (kategoriden bağımsız)", () => {
  it("senaryo kümesi en az 12 ürün ailesini ve üç kaynağı kapsar", () => {
    expect(new Set(IDENTITY_SCENARIOS.map((s) => s.family)).size).toBeGreaterThanOrEqual(12);
    expect(new Set(IDENTITY_SCENARIOS.map((s) => s.source))).toEqual(
      new Set(["photo", "text", "link"]),
    );
  });

  it.each(IDENTITY_SCENARIOS.map((s) => [s.id, s] as const))("%s", (_id, s) => {
    const out = run(s);
    expect(out === "not_wanted" ? out : out.kind).toBe(s.expect);
  });

  it("benzer ürün bulunması kimliği DOĞRULAMAZ: found yalnız exact/other_color için true", () => {
    for (const s of IDENTITY_SCENARIOS) {
      const out = run(s);
      if (out === "not_wanted") continue;
      expect(out.found, s.id).toBe(out.kind === "exact" || out.kind === "other_color");
    }
  });
});

describe("model işareti çıkarımı", () => {
  it("harf+rakam sözcükleri model sayılır, ölçü ve ebat sayılmaz", () => {
    expect(modelTokens("logitech k380 klavye", false)).toEqual(["k380"]);
    expect(modelTokens("galaxy s24 ultra", false)).toEqual(["s24"]);
    expect(modelTokens("17e model", false)).toEqual(["17e"]);
    expect(modelTokens("256gb ssd 4k 120hz 500ml 55inc", false)).toEqual([]);
    expect(modelTokens("205/55r16 lastik", false)).toEqual([]);
  });

  it("sade sayı yalnız marka bilinirken ve öndeki sözcükle birlikte kimliktir", () => {
    expect(modelTokens("iphone 15 pro", false)).toEqual([]);
    expect(modelTokens("iphone 15 pro", true)).toEqual(["iphone", "15"]);
    expect(modelTokens("samsung 55 inç tv", true)).toEqual([]);
    expect(modelTokens("2 kişilik çadır", true)).toEqual([]);
  });
});

describe("tek ürün hükmü", () => {
  const wanted = deriveWantedIdentity({
    origin: "photo",
    exactQuery: "Logitech MX Keys S",
    brand: "Logitech",
  });
  it("kimlik sözcüklerinin tamamı olmadan exact olunmaz", () => {
    expect(wanted).not.toBeNull();
    if (!wanted) return;
    expect(judgeItemIdentity(wanted, { title: "Logitech MX Keys S Klavye" })).toBe("exact");
    expect(judgeItemIdentity(wanted, { title: "Logitech MX Keys Klavye" })).toBe("similar");
    expect(judgeItemIdentity(wanted, { title: "Mekanik Klavye" })).toBe("unrelated");
  });

  it("renk sözcüğü kimlik çekirdeğine girmez; renk farkı varyanttır", () => {
    const w = deriveWantedIdentity({ origin: "photo", exactQuery: "Xiaomi Redmi Note 13 Mavi" });
    expect(w?.words).not.toContain("mavi");
    expect(
      judgeItemIdentity(w as NonNullable<typeof w>, { title: "Xiaomi Redmi Note 13 Mavi" }),
    ).toBe("exact");
  });

  it("barkod iki tarafta da varsa belirleyicidir (EAN-13 ve GTIN-14 eşitlenir)", () => {
    const w = deriveWantedIdentity({ origin: "link", title: "Kaynak Ürün", gtin: "8690000000011" });
    expect(w).not.toBeNull();
    if (!w) return;
    expect(judgeItemIdentity(w, { title: "Başka Başlık", gtin: "08690000000011" })).toBe("exact");
    expect(judgeItemIdentity(w, { title: "Kaynak Ürün", gtin: "8690000000028" })).toBe("unrelated");
  });

  it("tek sözcüklü fotoğraf kimliği kimlik sayılmaz (karar 0340 ile aynı)", () => {
    expect(deriveWantedIdentity({ origin: "photo", exactQuery: "Nike" })).toBeNull();
    expect(deriveWantedIdentity({ origin: "photo", exactQuery: null })).toBeNull();
  });

  // Canlı fotoğraf testi (30 Aralık): exactQuery "Logitech MX Keys Mini ve MX Anywhere 3" birleşik aranınca hiçbir başlık
  // tüm sözcükleri taşımadığı için gelen MX Keys Mini klavyelerinin TAMAMI "benzer" sınıfında kalıyordu.
  it("birleşik iki ürün adı hiçbir başlıkla tam eşleşmez; ayrı adlar eşleşir (bölme gerekçesi)", () => {
    const title = "Logitech MX Keys Mini Kablosuz Aydınlatmalı Klavye";
    const combined = deriveWantedIdentity({
      origin: "photo",
      exactQuery: "Logitech MX Keys Mini ve MX Anywhere 3",
    });
    expect(combined && judgeItemIdentity(combined, { title, brandName: "Logitech" })).toBe(
      "similar",
    );
    const first = deriveWantedIdentity({ origin: "photo", exactQuery: "Logitech MX Keys Mini" });
    expect(first && judgeItemIdentity(first, { title, brandName: "Logitech" })).toBe("exact");
  });
});
