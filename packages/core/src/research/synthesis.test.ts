/** Canlı testte (11 Aralık 2026) görülen cevap ve tablo kusurlarının regresyonu. */
import { describe, expect, it } from "vitest";
import type { LlmJsonRequest } from "../llm/client.ts";
import { buildTable, reconcile, validateSentence } from "./report.ts";
import { createNarrator, repairFlow } from "./synthesis.ts";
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

  const JUDGE = "Katı bir doğrulayıcısın";
  const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const narrate = (reply: (request: LlmJsonRequest) => Promise<unknown> | unknown) => {
    const texts: string[] = [];
    const narrator = createNarrator({
      question: "hangisi",
      aliases: () => ({}),
      claims: CLAIMS,
      sources: [source],
      publish: (text) => texts.push(text),
      ask: async (request) => {
        if (!request.systemInstruction.startsWith(JUDGE)) {
          return (await reply(request)) as Record<string, unknown>;
        }
        const indexes = [...request.input.matchAll(/#(\d+)([^\n]*)/g)];
        return {
          results: indexes.map((m) => ({
            index: Number(m[1]),
            supported: !m[2]?.includes("sorunsuz"),
            reason: "kanıtsız mutlak iddia",
          })),
        };
      },
    });
    return { narrator, texts };
  };
  const V12 = { entities: ["Dyson V12"], words: 40 };

  it("ürün gösterme kararı yalnız son bölümde istenir ve o bölümün cevabı geçerlidir (karar 0344)", async () => {
    const asked: boolean[] = [];
    const narrator = createNarrator({
      question: "nasıl çalışır",
      aliases: () => ({}),
      claims: CLAIMS,
      sources: [source],
      assessProducts: true,
      publish: () => {},
      ask: async (request) => {
        asked.push(JSON.stringify(request.schema).includes("showProducts"));
        return { sentences: [], showProducts: false };
      },
    });
    const [first, last] = narrator.plan(["ilk", "son"]);
    await first?.(V12);
    expect(narrator.showProducts()).toBeUndefined();
    await last?.(V12);
    expect(asked).toEqual([false, true]);
    expect(narrator.showProducts()).toBe(false);
  });

  it("hakemden ya da kuraldan geçmeyen cümle hiçbir bölümde yayımlanmaz", async () => {
    const { narrator, texts } = narrate(() => ({
      sentences: [
        sentence("Dyson V12 2,2 kg ağırlığında.", ["c2"]),
        sentence("Dyson V12 hiç sorunsuz çalışır.", ["c2"], true),
        sentence("Dyson V12 999 dakika çalışır.", ["c8"]),
      ],
    }));
    const [part] = narrator.plan(["tek"]);
    await part?.(V12);
    expect(texts).toEqual(["Dyson V12 2,2 kg ağırlığında."]);
    expect(narrator.dropped.map((d) => d.reason).sort()).toEqual([
      "kanıtsız mutlak iddia",
      "unevidenced_number",
    ]);
  });

  it("bölümler ters sırada bitse de sırayla yayımlanır; yazılamayan bölüm sırayı tıkamaz", async () => {
    const { narrator, texts } = narrate(async (request) => {
      if (request.input.includes("paragrafın: 1.")) await later(30);
      if (request.input.includes("paragrafın: 2.")) throw new Error("timeout");
      return {
        sentences: [
          request.input.includes("paragrafın: 1.")
            ? sentence("Dyson V12 2,2 kg ağırlığında.", ["c2"])
            : sentence("Dyson V12 60 dakika çalışır.", ["c8"]),
        ],
      };
    });
    await Promise.all(narrator.plan(["bir", "iki", "üç"]).map((part) => part(V12)));
    expect(texts).toEqual(["Dyson V12 2,2 kg ağırlığında.", "Dyson V12 60 dakika çalışır."]);
    expect(narrator.failed()).toBe(1);
  });

  it("sonraki bölüm okunan metni görür; kapanınca hiçbir şey eklenmez", async () => {
    const inputs: string[] = [];
    const { narrator, texts } = narrate((request) => {
      inputs.push(request.input);
      return { sentences: [sentence("Dyson V12 2,2 kg ağırlığında.", ["c2"])] };
    });
    const [first, second] = narrator.plan(["bir", "iki"]);
    await first?.(V12);
    narrator.close();
    await second?.(V12);
    narrator.say("geç cümle");
    expect(inputs[1]).toContain("okuduğu metin: Dyson V12 2,2 kg ağırlığında.");
    expect(texts).toHaveLength(1);
  });
});
