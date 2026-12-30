import { describe, expect, it } from "vitest";
import { RESEARCH_COPY, researchNoteKind } from "./research-copy.ts";

// Karar 0357: "tamamlayamadım" uyarısı yalnız gerçekten başlamış ve başarısız olmuş araştırmada.
const run = (status: string, failure: string | null, texts: string[] = []) => ({
  status,
  failure,
  texts,
});

describe("researchNoteKind", () => {
  it("başlayıp başarısız olan koşu uyarı alır", () => {
    for (const failure of ["no_sources", "interrupted", "no_models", "unknown", "fetch_error"]) {
      expect(researchNoteKind(run("failed", failure))).toBe("started");
    }
    expect(researchNoteKind(run("failed", null))).toBe("started");
  });

  it("hiç başlamayan koşu başarısızlık uyarısı almaz", () => {
    expect(researchNoteKind(run("failed", "not_configured"))).toBe("none");
    expect(researchNoteKind(run("failed", "expired"))).toBe("none");
  });

  it("günlük sınır başarısızlık değil sınır bilgisidir", () => {
    expect(researchNoteKind(run("failed", "budget"))).toBe("budget");
    expect(RESEARCH_COPY.failures.budget).not.toMatch(/tamamlayamadım/);
  });

  it("bilinçli atlanan, iptal, biten ya da metin yayımlamış koşu uyarı almaz", () => {
    expect(researchNoteKind(run("skipped", "ineligible_question"))).toBe("none");
    expect(researchNoteKind(run("skipped", "not_needed"))).toBe("none");
    expect(researchNoteKind(run("cancelled", "user"))).toBe("none");
    expect(researchNoteKind(run("done", null, ["metin"]))).toBe("none");
    expect(researchNoteKind(run("failed", "interrupted", ["kısmi metin"]))).toBe("none");
  });
});
