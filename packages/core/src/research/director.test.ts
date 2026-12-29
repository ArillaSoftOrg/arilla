import { describe, expect, it } from "vitest";
import { DIRECTOR_SYSTEM, directResearch, mergeConstraints } from "./director.ts";
import { groundedModels } from "./discover.ts";
import type { ResearchContext } from "./types.ts";

const context = (over: Partial<ResearchContext> = {}): ResearchContext => ({
  messages: [{ role: "user", text: "Tefal mi Shark mı almalıyım?" }],
  asked: 0,
  ...over,
});
const answer = (value: Record<string, unknown>) => async () => value;

describe("yönlendirici kararı", () => {
  it("soru, seçeneklerle ya da seçeneksiz olabilir", async () => {
    const open = await directResearch(
      { question: "x", context: context() },
      answer({ depth: "full", clarify: "Ne için kullanacaksın?", options: [] }),
    );
    expect([open.action, open.options]).toEqual(["clarify", []]);
    const closed = await directResearch(
      { question: "x", context: context() },
      answer({ depth: "full", clarify: "Hangi tür?", options: ["Dikey", "Robot", "Dikey"] }),
    );
    expect(closed.options).toEqual(["Dikey", "Robot"]);
  });

  it("model adı olmayan bilgi sorusunda konu araştırılır; yalnız `topics` açıkken (karar 0344)", async () => {
    const raw = {
      depth: "full",
      discover: true,
      entities: [],
      queries: ["OLED burn-in test"],
      topic: "ekran yanması",
      topicNames: ["burn-in"],
    };
    const question = "OLED televizyonlarda ekran yanması yaygın mı?";
    const on = await directResearch({ question, topics: true }, answer(raw));
    expect(on.discover).toBe(false);
    expect(on.plan.entities).toEqual(["ekran yanması"]);
    expect(on.plan.aliases).toEqual({ "ekran yanması": ["burn-in"] });
    const off = await directResearch({ question }, answer(raw));
    expect([off.discover, off.plan.entities]).toEqual([true, []]);
    // Adı geçen model her zaman esastır.
    const model = await directResearch(
      { question: "Sony WH-1000XM5 ekran", topics: true },
      answer({ ...raw, discover: false, entities: ["Sony WH-1000XM5"] }),
    );
    expect(model.plan.entities).toEqual(["Sony WH-1000XM5"]);
  });

  it("iki sorudan sonra ya da soru atlanınca bir daha sormaz", async () => {
    for (const over of [{ asked: 2 }, { skipped: true }]) {
      const result = await directResearch(
        { question: "x", context: context(over) },
        answer({ depth: "full", clarify: "Bütçen ne?" }),
      );
      expect(result.action).toBe("research");
    }
  });

  it("model sohbeti, bilinen koşulları ve son mesajı birlikte görür; ad görmez", async () => {
    let seen = "";
    await directResearch(
      {
        question: "belirli bir model düşünmüyorum",
        context: context({
          known: { category: "dikey süpürge", budgetMax: 50_000 },
          shown: ["Tefal X-Force Flex"],
          asked: 1,
        }),
      },
      async (request) => {
        seen = request.input;
        return { depth: "full" };
      },
    );
    for (const part of [
      "Tefal mi Shark mı",
      "en fazla 50000 TL",
      "dikey süpürge",
      "Tefal X-Force Flex",
      "Sorulan soru sayısı: 1",
      "Son mesaj: belirli bir model düşünmüyorum",
    ]) {
      expect(seen).toContain(part);
    }
  });

  it("koşullar turlar arasında kaybolmaz; yeni konuda eski koşul taşınmaz", () => {
    const empty = {
      category: null,
      brands: [],
      budgetMin: null,
      budgetMax: null,
      requirements: [],
    };
    const previous = {
      ...empty,
      category: "dikey süpürge",
      brands: ["Tefal", "Shark"],
      budgetMax: 50_000,
      requirements: ["evcil hayvan"],
    };
    expect(mergeConstraints(empty, undefined, previous, false)).toEqual(previous);
    expect(mergeConstraints({ ...empty, budgetMax: 30_000 }, undefined, previous, false)).toEqual({
      ...previous,
      budgetMax: 30_000,
    });
    expect(mergeConstraints(empty, undefined, previous, true)).toEqual(empty);
  });
});

describe("model keşfi", () => {
  const hits = [
    { url: "https://a.com", title: "Shark Stratos ve Dyson V15", snippet: "", date: null },
  ];
  it("yalnız sonuçlarda geçen ve istenen markadaki model kalır", () => {
    expect(
      groundedModels(["Shark Stratos", "Dyson V15", "Shark Uydurma", "Shark"], hits, ["Shark"]),
    ).toEqual(["Shark Stratos"]);
  });
});

describe("yönlendirici sözleşmesi (karar 0310)", () => {
  it("karşılaştırma/seçim kendiliğinden araştırma sayılmaz; katalog kanıtı önce gelir", () => {
    expect(DIRECTOR_SYSTEM).toContain("kataloğun ve sohbet hafızasının yettiği yerde");
    expect(DIRECTOR_SYSTEM).not.toContain(
      '"full" = karşılaştırma, seçim ya da ihtiyaca göre tavsiye',
    );
    expect(DIRECTOR_SYSTEM).toContain("bağımsız ölçüm değildir");
  });

  it("depth none katalog yoluna gider ve gerekçe kaydedilir (araştırma başlamaz)", async () => {
    const directive = await directResearch({ question: "S10 ile S10+ farkı ne?" }, async () => ({
      depth: "none",
      clarify: "",
      options: [],
      category: "",
      brands: [],
      budgetMin: 0,
      budgetMax: 0,
      requirements: [],
      newTopic: false,
      question: "S10 ile S10+ farkı",
      goal: "",
      criteria: [],
      discover: false,
      entities: [],
      queries: [],
      aliases: [],
      reply: "",
      intro: "",
      reuse: false,
      reason: "katalog kanıtı yeterli",
    }));
    expect(directive.action).toBe("search");
    expect(directive.reason).toBe("katalog kanıtı yeterli");
  });
});
