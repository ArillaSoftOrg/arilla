/** Canlı testte (11 Aralık 2026) görülen cevap ve tablo kusurlarının regresyonu. */
import { describe, expect, it } from "vitest";
import type { LlmJsonRequest } from "../llm/client.ts";
import { buildTable, reconcile, validateSentence } from "./report.ts";
import { composeAnswer, repairFlow } from "./synthesis.ts";
import type { Claim, ReportSentence, Source } from "./types.ts";
import { normalizeValue } from "./units.ts";

const ENTITIES = ["Dyson V15", "Dyson V12"];
const claim = (id: string, entity: string, attribute: string, value: string): Claim => ({
  id,
  sourceId: "s1",
  entity,
  attribute,
  value,
  quote: `${entity} ${attribute} ${value}`,
  kind: "spec",
});
const source: Source = {
  id: "s1",
  url: "https://example.com",
  title: "Review",
  snippet: "",
  date: null,
  domain: "example.com",
  tier: "review",
};
const CLAIMS = [
  claim("c1", "Dyson V15", "ağırlık", "3,08 kg (6.8 lbs.)"),
  claim("c2", "Dyson V12", "ağırlık", "2.2 kg"),
  claim("c3", "Dyson V15", "ağirlik ve ergonomi", "3 kg"),
  claim("c4", "Dyson V12", "ağirlik ve ergonomi", "2.4 kg"),
  claim("c5", "Dyson V15", "toz haznesi kapasitesi", "0.77 litres"),
  claim("c6", "Dyson V12", "hazne kapasitesi", "0.35L"),
  claim("c7", "Dyson V15", "pil ömrü", "60 minutes"),
  claim("c8", "Dyson V12", "çalışma süresi", "60 dakika"),
];

describe("tablo", () => {
  it("birimler ve ondalıklar Türkçe", () => {
    expect(normalizeValue("0.77 litres")).toBe("0,77 L");
    expect(normalizeValue("0.35L")).toBe("0,35 L");
    expect(normalizeValue("60 minutes")).toBe("60 dakika");
    expect(normalizeValue("3,08 kg (6.8 lbs.)")).toBe("3,08 kg");
    expect(normalizeValue("Bluetooth 5.3")).toBe("Bluetooth 5.3");
  });

  it("ölçülen değer nitelemenin önüne geçer", () => {
    const { best } = reconcile(
      [
        claim("a", "Dyson V15", "ses seviyesi", "mükemmel"),
        claim("b", "Dyson V15", "gürültü seviyesi", "76 dB"),
      ],
      [source],
    );
    expect(best.map((c) => c.value)).toEqual(["76 dB"]);
  });

  it("eş özellik tek satır; yuvarlama gizlenir, gerçek çelişki gösterilir", () => {
    const { best, alternatives } = reconcile(CLAIMS, [source]);
    const table = buildTable(best, ENTITIES, alternatives);
    expect(table.map((r) => r.attribute)).toEqual([
      "Ağırlık",
      "Toz haznesi kapasitesi",
      "Pil ömrü",
    ]);
    const [v15, v12] = table[0]?.cells ?? [];
    expect([v15?.value, v15?.alternatives]).toEqual(["3,08 kg", undefined]);
    expect([v12?.value, v12?.alternatives]).toEqual(["2,2 kg", ["2,4 kg"]]);
    // Çelişen değerin bilgisi de yazara verilir (atıf yapabilsin).
    expect(reconcile(CLAIMS, [source]).disputed.map((c) => c.id)).toEqual(["c4"]);
  });
});

const sentence = (text: string, claimIds: string[], inference = false): ReportSentence => ({
  text,
  claimIds,
  inference,
});

describe("cevap akışı", () => {
  it("dayanağı silinen cümle yarım başlamaz", () => {
    const first = sentence("Dyson V15 78 dB ses çıkarır.", ["c1"]);
    const second = sentence("Buna karşılık Dyson V12 82 dB'ye çıkar.", ["c2"]);
    const third = sentence("Bu fark küçük odada hissedilir.", ["c2"], true);
    expect(repairFlow([first, second], new Set([second]))[0]?.text).toBe(
      "Dyson V12 82 dB'ye çıkar.",
    );
    expect(repairFlow([second, third], new Set([third]))).toEqual([]);
    expect(repairFlow([first, second], new Set([first, second]))).toEqual([first, second]);
  });

  it("yorumda iki kanıtın farkı yazılabilir, olguda yeni sayı yazılamaz", () => {
    const byId = new Map(CLAIMS.map((c) => [c.id, c]));
    const text = "Dyson V15 haznesi Dyson V12'den 0,42 L büyük.";
    expect(validateSentence(sentence(text, ["c5", "c6"], true), byId, ENTITIES)).toBeNull();
    expect(validateSentence(sentence(text, ["c5", "c6"]), byId, ENTITIES)).toBe(
      "unevidenced_number",
    );
  });

  it("reddedilen cümle gerekçesiyle bir kez yeniden yazdırılır, desteksiz olan yayımlanmaz", async () => {
    const inputs: string[] = [];
    let writes = 0;
    const ask = async (request: LlmJsonRequest) => {
      if (request.systemInstruction.startsWith("Katı bir doğrulayıcısın")) {
        const bad = [...request.input.matchAll(/#(\d+)[^\n]*sorunsuz/g)].map((m) => Number(m[1]));
        return {
          results: [0, 1, 2].map((index) => ({
            index,
            supported: !bad.includes(index),
            reason: "kanıtsız mutlak iddia",
          })),
        };
      }
      inputs.push(request.input);
      writes++;
      return {
        verdict: [
          sentence(
            writes === 1 ? "Dyson V12 hiç sorunsuz çalışır." : "Dyson V12 daha hafif görünüyor.",
            ["c2"],
            true,
          ),
        ],
        sections: [],
        unknowns: [],
      };
    };
    const answer = await composeAnswer({
      question: "hangisi",
      criteria: ["ağırlık"],
      entities: ENTITIES,
      aliases: {},
      claims: CLAIMS,
      sources: [source],
      ask,
      canRevise: () => true,
    });
    expect(inputs[1]).toContain("kanıtsız mutlak iddia");
    expect(answer.verdict.map((s) => s.text)).toEqual(["Dyson V12 daha hafif görünüyor."]);
  });
});
