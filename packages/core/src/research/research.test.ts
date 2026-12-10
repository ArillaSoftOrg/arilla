import { describe, expect, it } from "vitest";
import type { LlmClient, LlmJsonRequest } from "../llm/client.ts";
import { memoryLedger } from "./budget.ts";
import { mentionsModel, numbersIn, validateClaims } from "./claims.ts";
import { isResearchable, runResearch, safeQueries } from "./engine.ts";
import { createPageReader, decodeBody, htmlToText } from "./page.ts";
import { fixedUrlProvider, perplexityProvider } from "./providers.ts";
import { selectSources } from "./sources.ts";
import type { ResearchEvent, Source } from "./types.ts";

const source: Source = {
  id: "s1",
  url: "https://www.example.com/s24",
  domain: "example.com",
  tier: "review",
  title: "Samsung Galaxy S24 inceleme",
  snippet: "",
  date: null,
};
const MODELS = ["Samsung Galaxy S24", "Samsung Galaxy S25"];
const draft = (over: Partial<Parameters<typeof validateClaims>[0][number]>) => ({
  entity: "Samsung Galaxy S24",
  attribute: "Batarya",
  value: "4000 mAh",
  quote: "Batarya kapasitesi 4.000 mAh",
  kind: "spec",
  ...over,
});

describe("bilgi doğrulama", () => {
  const page = "Samsung Galaxy S24 inceleme\nBatarya kapasitesi 4.000 mAh ve ekran 6,2 inç.";

  it("alıntı sayfada aynen geçerse kabul eder", () => {
    expect(validateClaims([draft({})], source, page, MODELS).claims).toHaveLength(1);
  });

  it.each([
    [draft({ quote: "Batarya kapasitesi 5.000 mAh" }), "quote_missing"],
    [draft({ value: "4900 mAh" }), "number_mismatch"],
    [draft({ entity: "Samsung Galaxy S25" }), "wrong_model"],
    [draft({ entity: "iPhone 16" }), "unknown_entity"],
  ])("reddeder: %#", (claim, reason) => {
    expect(validateClaims([claim], source, page, MODELS).rejected).toEqual([reason]);
  });

  it("başka sürümün sayfasındaki bilgi temel modele yazılmaz", () => {
    const ultra = { ...source, title: "Galaxy S24 Ultra inceleme" };
    const text = "Galaxy S24 Ultra\nBatarya kapasitesi 5.000 mAh";
    const claim = draft({ value: "5000 mAh", quote: "Batarya kapasitesi 5.000 mAh" });
    expect(validateClaims([claim], ultra, text, MODELS).rejected).toEqual(["wrong_model"]);
    expect(mentionsModel("iPhone 16", "iPhone 16 Pro kamera")).toBe(false);
    expect(mentionsModel("iPhone 16 Pro", "iPhone 16 Pro kamera")).toBe(true);
  });

  it("Türkçe binlik ve ondalık", () => {
    expect(numbersIn("4.000 mAh, 6,2 inç, 12 GB")).toEqual(["4000", "6.2", "12"]);
  });
});

describe("kaynak seçimi ve sayfa", () => {
  it("üretici ve inceleme öne geçer; perakendeci, sosyal ve PDF alınmaz", () => {
    const hit = (url: string, title = "Samsung Galaxy S24") => ({
      url,
      title,
      snippet: "",
      date: null,
    });
    const picked = selectSources(
      [
        hit("https://blog.example.org/s24"),
        hit("https://www.trendyol.com/s24"),
        hit("https://www.youtube.com/watch"),
        hit("https://www.samsung.com/tr/s24.pdf"),
        hit("https://www.gsmarena.com/s24"),
        hit("https://www.samsung.com/tr/s24"),
      ],
      ["Samsung Galaxy S24"],
      8,
    );
    expect(picked.map((s) => `${s.domain}:${s.tier}`)).toEqual([
      "samsung.com:manufacturer",
      "gsmarena.com:review",
      "blog.example.org:other",
    ]);
  });

  it("HTML düz metne iner; eski Türkçe kodlama çözülür", () => {
    expect(htmlToText("<nav>menü</nav><p>Ekran&nbsp;6,2</p><script>x()</script><p>iyi</p>")).toBe(
      "Ekran 6,2\niyi",
    );
    expect(decodeBody(Buffer.from([0xfe, 0xf0]), "text/html; charset=windows-1254")).toBe("şğ");
  });

  it("robots yasağında sayfa istenmez", async () => {
    const asked: string[] = [];
    const reader = createPageReader(async (url) => {
      asked.push(url);
      return {
        status: 200,
        contentType: "text/plain",
        contentLength: null,
        body: Buffer.from("User-agent: *\nDisallow: /"),
        finalUrl: url,
      };
    });
    expect(await reader("https://example.com/a")).toEqual({ ok: false, reason: "robots" });
    expect(asked).toEqual(["https://example.com/robots.txt"]);
  });

  it("arama isteği anahtarı yalnız başlıkta taşır", async () => {
    let sent: RequestInit | undefined;
    const provider = perplexityProvider("gizli", (async (_url: string, init: RequestInit) => {
      sent = init;
      return new Response(JSON.stringify({ results: [{ url: "https://a.com", title: "a" }] }));
    }) as typeof fetch);
    expect(await provider.search(["x"])).toHaveLength(1);
    expect(String(sent?.body)).not.toContain("gizli");
  });
});

describe("gizlilik ve bütçe", () => {
  it("kişisel veri taşıyan soru ve sorgu servise gitmez", () => {
    expect(isResearchable("Samsung S24 mü S25 mi?")).toBe(true);
    const long = `${"telefon kamerası iyi olsun ".repeat(6)} bana 0532 123 45 67 numarasından ulaş`;
    expect(isResearchable(long)).toBe(false);
    expect(safeQueries(["samsung s24 batarya", "ali@example.com s24"])).toEqual([
      "samsung s24 batarya",
    ]);
  });

  it("günlük tavan aşılacaksa ayrılmaz; gün değişince sıfırlanır", () => {
    let day = "2026-12-11T10:00:00Z";
    const ledger = memoryLedger({ day: "", spent: 0 }, 100, () => new Date(day));
    expect(ledger.reserve(80)).toBe(true);
    expect(ledger.reserve(30)).toBe(false);
    ledger.settle(80, 10);
    expect(ledger.spentToday()).toBe(10);
    day = "2026-12-12T00:00:01Z";
    expect(ledger.spentToday()).toBe(0);
  });
});

describe("tam koşu (sahte model ve arama)", () => {
  const text = (model: string, mah: string) =>
    `${model} inceleme. ${"Genel bilgi metni. ".repeat(12)}\n${model} batarya kapasitesi ${mah} mAh.`;
  const fake = (answers: (request: LlmJsonRequest) => unknown): LlmClient => ({
    modelVersion: "gemini-3.5-flash-lite",
    async generateJson(request, options) {
      const usage = { inputTokens: 1000, outputTokens: 100, thoughtTokens: 0, totalTokens: 1100 };
      options?.onCall?.({ modelVersion: this.modelVersion, httpStatus: 200, usage });
      return { value: answers(request), usage, modelVersion: this.modelVersion };
    },
  });
  const model = fake((request) => {
    const system = request.systemInstruction;
    if (system.includes("araştırma planına")) {
      return {
        goal: "karar",
        criteria: ["batarya"],
        entities: MODELS,
        queries: ["s24 batarya", "s25 batarya"],
      };
    }
    if (system.includes("somut bilgileri çıkar")) {
      const name = request.input.includes("Başlık: https://a.com") ? MODELS[0] : MODELS[1];
      const mah = name === MODELS[0] ? "4000" : "4100";
      return {
        claims: [
          {
            entity: name,
            attribute: "batarya",
            value: `${mah} mAh`,
            quote: `${name} batarya kapasitesi ${mah} mAh`,
            kind: "spec",
          },
        ],
      };
    }
    if (system.includes("Katı bir doğrulayıcısın")) {
      return { results: [{ index: 0, supported: true }] };
    }
    return {
      verdict: [
        { text: "S25 bataryası biraz daha büyük.", claimIds: ["c1", "c2"], inference: false },
      ],
      sections: [
        {
          title: "Batarya",
          sentences: [{ text: "9999 mAh.", claimIds: ["c1"], inference: false }],
        },
      ],
      unknowns: ["kamera"],
    };
  });

  it("olaylar gerçek adımları izler; uydurma sayı rapora girmez; maliyet yazılır", async () => {
    const events: ResearchEvent["type"][] = [];
    const ledger = memoryLedger();
    const result = await runResearch(
      { question: "Samsung S24 mü S25 mi?", depth: "light" },
      {
        writer: model,
        reader: model,
        search: fixedUrlProvider(["https://a.com/s24", "https://b.com/s25"]),
        readPage: async (url) => ({
          ok: true,
          text: url.includes("a.com") ? text(MODELS[0]!, "4000") : text(MODELS[1]!, "4100"),
        }),
        ledger,
        onEvent: (e) => events.push(e.type),
      },
    );
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(result.report.verdict).toHaveLength(1);
    expect(result.report.sections).toEqual([]);
    expect(result.stats.droppedSentences).toEqual({ unevidenced_number: 1 });
    expect(result.report.table[0]?.cells.map((c) => c.value).sort()).toEqual([
      "4000 mAh",
      "4100 mAh",
    ]);
    expect(events).toEqual(
      expect.arrayContaining([
        "plan",
        "query",
        "source_read",
        "claims",
        "compare",
        "verify",
        "done",
      ]),
    );
    expect(result.stats.usdMicros).toBeGreaterThan(0);
    expect(ledger.spentToday()).toBe(result.stats.usdMicros);
  });

  it("bütçe dolunca model hiç çağrılmaz", async () => {
    const result = await runResearch(
      { question: "Samsung S24 mü S25 mi?", depth: "full" },
      {
        writer: fake(() => {
          throw new Error("çağrılmamalı");
        }),
        reader: model,
        search: fixedUrlProvider([]),
        readPage: async () => ({ ok: false, reason: "x" }),
        ledger: memoryLedger({ day: "", spent: 0 }, 1),
      },
    );
    expect(result).toEqual({ status: "skipped", reason: "budget" });
  });
});
