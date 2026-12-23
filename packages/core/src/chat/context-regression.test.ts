/**
 * Cok turlu baglam regresyonlari (karar 0304). Model YOK: modelin dondurdugu yamalar sabittir,
 * sunucunun birlestirme ve arama kurulumu olculur. Modelin kendi davranisi gercek sohbet kabulunde.
 */
import { describe, expect, it } from "vitest";
import type { SearchIntentPatch } from "./contract.ts";
import { emptyIntent, mergeSearchIntent, parseStoredIntent } from "./intent.ts";
import { interpretTurn } from "./interpreter.ts";
import { intentToQueryObject } from "./search-adapter.ts";

const patch = (more: Partial<SearchIntentPatch>): SearchIntentPatch => ({
  reset: false,
  clear: false,
  remove: [],
  ...more,
});

const run = (...patches: SearchIntentPatch[]) => {
  let intent = null as ReturnType<typeof mergeSearchIntent>;
  for (const step of patches) intent = mergeSearchIntent(intent, step);
  if (!intent) throw new Error("niyet yok");
  return intent;
};

describe("konu degisimi eski kisit ve varsayimi tasimaz", () => {
  it("telefon -> masa lambasi: marka, butce, nitelik ve alt tur varsayimi duser", () => {
    const intent = run(
      patch({
        query: "telefon",
        brand: "Samsung",
        priceMax: 15000,
        secondaryTerms: ["tuslu"],
        attributes: { use_case: "fotoğraf" },
      }),
      patch({ relation: "new_independent", query: "masa lambası" }),
    );
    expect(intent).toMatchObject({ brand: null, priceMax: null, attributes: {} });
    expect(intent.secondaryTerms).toBeUndefined();
    const query = intentToQueryObject(intent, []);
    expect(query.text).toBe("masa lambası");
    expect(query.filters.price_max).toBeUndefined();
    expect(query.secondary_terms).toBeUndefined();
  });

  it("ayni aramanin daraltilmasi varsayimi korur, sorgu degisince dusurur", () => {
    const first = patch({ query: "telefon", secondaryTerms: ["tuslu"] });
    expect(run(first, patch({ priceMax: 20000 })).secondaryTerms).toEqual(["tuslu"]);
    expect(run(first, patch({ query: "tuşlu telefon" })).secondaryTerms).toBeUndefined();
  });

  it("kullanici sonradan ikincil alt turu isterse geri itilmez", () => {
    const intent = run(
      patch({ query: "telefon", secondaryTerms: ["tuslu"] }),
      patch({ attributes: { type: "tuşlu" } }),
    );
    expect(intentToQueryObject(intent, []).secondary_terms).toBeUndefined();
  });

  it("dislanan marka daraltmada korunur, saklanan niyet geri okununca kaybolmaz", () => {
    const intent = run(
      patch({ query: "kulaklık", excludeBrands: ["Philips"], secondaryTerms: ["oyuncak"] }),
      patch({ colors: ["siyah"] }),
    );
    const restored = parseStoredIntent(JSON.parse(JSON.stringify(intent)));
    expect(restored).toMatchObject({ excludeBrands: ["Philips"], secondaryTerms: ["oyuncak"] });
    expect(parseStoredIntent(JSON.parse(JSON.stringify(emptyIntent("x"))))).not.toHaveProperty(
      "secondaryTerms",
    );
  });
});

describe("alt tur sozcukleri cikti kokunden gelir", () => {
  const request = {
    input: { kind: "text" as const, text: "telefon" },
    messages: [{ role: "user" as const, kind: "text" as const, text: "telefon" }],
    currentIntent: null,
  };
  const interpreter = (value: unknown) => ({
    modelVersion: "test",
    interpret: async () => ({ value, modelVersion: "test" }),
  });
  const search = { action: "search", message: "Arıyorum.", intent: { query: "telefon" } };

  it("arama turunda niyete yazilir", async () => {
    const outcome = await interpretTurn(
      interpreter({ ...search, secondaryTerms: ["tuşlu"] }) as never,
      request as never,
    );
    expect(outcome).toMatchObject({ kind: "turn", secondaryTerms: ["tuşlu"] });
  });

  it("model ciktisi reddedilip yedege dusulse de korunur", async () => {
    const outcome = await interpretTurn(
      interpreter({ action: "clarify", message: "?", secondaryTerms: ["tuşlu"] }) as never,
      request as never,
    );
    expect(outcome).toMatchObject({ source: "fallback", secondaryTerms: ["tuşlu"] });
  });
});
