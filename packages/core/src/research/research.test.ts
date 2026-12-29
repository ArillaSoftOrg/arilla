import { describe, expect, it } from "vitest";
import type { LlmClient, LlmJsonRequest } from "../llm/client.ts";
import { memoryLedger } from "./budget.ts";
import { mentionsModel, numbersIn, sameIdentity, validateClaims } from "./claims.ts";
import { directiveFromMove } from "./director.ts";
import { isResearchable, runResearch, safeQueries } from "./engine.ts";
import { groundEntities } from "./entities.ts";
import { createPageReader, decodeBody, htmlToText } from "./page.ts";
import { fixedUrlProvider, perplexityProvider } from "./providers.ts";
import { validateSentence } from "./report.ts";
import { selectSources, tierOf } from "./sources.ts";
import type { Directive, ResearchEvent, Source } from "./types.ts";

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
    expect(mentionsModel("Samsung Galaxy S24", "Galaxy S24 FE 256 GB")).toBe(false);
    expect(mentionsModel("iPhone 16 Pro", "iPhone 16 Pro kamera")).toBe(true);
  });

  const compare = (value: string, quote: string, entity = "Samsung Galaxy S24") =>
    draft({ entity, value, quote });
  const article = {
    ...source,
    title: "Galaxy S24 ve Galaxy S25 karşılaştırma",
  };

  it("karşılaştırma sayfasında bilgi alıntıdan önceki en yakın modele aittir", () => {
    const text =
      "Galaxy S24\nEkran 6,2 inç ve batarya 4.000 mAh.\nGalaxy S25\nİşlemci Snapdragon 8 Elite.";
    const own = compare("4000 mAh", "batarya 4.000 mAh");
    expect(validateClaims([own], article, text, MODELS).claims).toHaveLength(1);
    const wrong = compare("Snapdragon 8 Elite", "İşlemci Snapdragon 8 Elite");
    expect(validateClaims([wrong], article, text, MODELS).rejected).toEqual(["wrong_model"]);
  });

  it("yan yana iki model başlığı (tablo) belirsizdir", () => {
    const text = "Özellik Galaxy S24 Galaxy S25\nBatarya 4.000 mAh 4.000 mAh";
    const claim = compare("4000 mAh", "Batarya 4.000 mAh", "Samsung Galaxy S25");
    expect(validateClaims([claim], article, text, MODELS).rejected).toEqual(["wrong_model"]);
  });

  it("marka yazılmasa da ad tanınır; ölçü, model sayılmaz; başka sürüm ayrıdır", () => {
    expect(mentionsModel("Dior Sauvage", "Sauvage kalıcılığı iyi")).toBe(true);
    expect(mentionsModel("Dior Sauvage", "Sauvage Elixir çok yoğun")).toBe(false);
    expect(mentionsModel("iPhone 16", "cihazda 16 GB bellek var")).toBe(false);
    expect(mentionsModel("MacBook Air M4", "MacBook Pro M4 fanlıdır")).toBe(false);
    expect(mentionsModel("Samsung Galaxy S24", "Galaxy S24+ daha büyük")).toBe(false);
  });

  it("lansman öncesi söylenti özellik sayılmaz", () => {
    const text = "Galaxy S24\nInsider gehen davon aus, dass das Gerät 8 GB RAM hat.";
    const claim = compare("8 GB", "das Gerät 8 GB RAM hat");
    expect(validateClaims([claim], source, text, MODELS).rejected).toEqual(["rumor"]);
  });

  it("Pro aranırken yalın modelin cümlesi Pro'ya yazılmaz", () => {
    const pro = ["Xiaomi 14T Pro"];
    const joint = { ...source, title: "Xiaomi 14T and Xiaomi 14T Pro review" };
    const text =
      "The Xiaomi 14T scores with natural colors.\nIn low light strong noise is noticeable.";
    const claim = compare("noise", "strong noise is noticeable", "Xiaomi 14T Pro");
    expect(validateClaims([claim], joint, text, pro).rejected).toEqual(["wrong_model"]);
    const own = "The Xiaomi 14T Pro has a 5000 mAh battery.\nIt charges at 120 W.";
    const charge = compare("120 W", "It charges at 120 W", "Xiaomi 14T Pro");
    expect(validateClaims([charge], joint, own, pro).claims).toHaveLength(1);
  });

  it("ekran boyutu adı bölmez; ortak ailede kod tek başına modeli gösterir", () => {
    expect(mentionsModel("MacBook Air M4", "MacBook Air (13-inch, M4, 2025)")).toBe(true);
    const chips = ["Apple MacBook Air M4", "Apple MacBook Air M5"];
    const page = { ...source, title: "MacBook Air M5 vs. M4" };
    const text = "MacBook Air M5 is faster.\nThe M4 models offer 120GB/s bandwidth.";
    const claim = compare("120GB/s", "120GB/s", chips[0]);
    expect(validateClaims([claim], page, text, chips).claims).toHaveLength(1);
  });

  it("alıntı noktalama ve satır sonu farkına dayanır, sözcük sırasına sadıktır", () => {
    const text = "Galaxy S24\nEkran: 6,2 inç\nBatarya — 4.000 mAh";
    const ok = compare("4000 mAh", "Batarya: 4.000 mAh");
    expect(validateClaims([ok], source, text, MODELS).claims).toHaveLength(1);
    const swapped = compare("4000 mAh", "4.000 mAh Batarya");
    expect(validateClaims([swapped], source, text, MODELS).rejected).toEqual(["quote_missing"]);
  });

  it("karşılaştırma tablosunda değer yalnız kendi sütununun modeline aittir", () => {
    const text = htmlToText(
      "<table><tr><th>Özellik</th><th>Galaxy S24</th><th>Galaxy S25</th></tr>" +
        "<tr><td>Ağırlık</td><td>167 gram</td><td>162 gram</td></tr></table>",
    );
    expect(text).toContain("[Galaxy S25] Ağırlık: 162 gram");
    const page = { ...source, title: "karşılaştırma" };
    const right = compare("162 gram", "Ağırlık: 162 gram", "Samsung Galaxy S25");
    expect(validateClaims([right], page, text, MODELS).claims).toHaveLength(1);
    const wrong = compare("162 gram", "Ağırlık: 162 gram", "Samsung Galaxy S24");
    expect(validateClaims([wrong], page, text, MODELS).rejected).toEqual(["wrong_model"]);
  });

  it("yalnız marka adına teknik değer yazılmaz", () => {
    const claim = compare("9 kg", "kapasite 9 kg", "Bosch");
    const text = "Bosch\nkapasite 9 kg";
    expect(validateClaims([claim], source, text, ["Arçelik", "Bosch"]).rejected).toEqual([
      "brand_level",
    ]);
  });

  it.each([
    [
      ["Arçelik 9100 PMX 9 kg Çamaşır Makinesi", "Bosch WGA142X0TR Serie 4 9 kg Çamaşır Makinesi"],
      "Arçelik 9 kg çamaşır makinesi mi Bosch mu?",
      ["Arçelik", "Bosch"],
    ],
    [
      ["Apple iPad Air M3", "Apple iPad Air M2", "Apple iPad Pro M4"],
      "iPad Air M3 not almak için uygun mu?",
      ["Apple iPad Air M3"],
    ],
    [
      ["Cybex Sirona", "Cybex Sirona T i-Size", "Cybex Sirona Gi i-Size"],
      "Cybex Sirona hangi yaşa kadar kullanılır?",
      ["Cybex Sirona"],
    ],
    [
      ["Giorgio Armani Acqua di Gio EDT", "Giorgio Armani Acqua di Gio Parfum"],
      "Ofis için Acqua di Gio uygun mu?",
      ["Giorgio Armani Acqua di Gio"],
    ],
    [
      ["Samsung Galaxy S24", "Samsung Galaxy S25"],
      "Samsung Galaxy S24 mü S25 mi?",
      ["Samsung Galaxy S24", "Samsung Galaxy S25"],
    ],
    [
      ["Xiaomi Smart Air Purifier 4 Pro"],
      "Xiaomi hava temizleyici 4 Pro kaç metrekareye yeter?",
      ["Xiaomi Smart Air Purifier 4 Pro"],
    ],
  ])("plan adları soruya bağlanır: %#", (planned, question, expected) => {
    expect(groundEntities(planned, question)).toEqual(expected);
  });

  it("mağaza fiyatı kanıt olmaz", () => {
    const claim = compare("$89.00", "Batarya kapasitesi 4.000 mAh");
    const text = "Galaxy S24\nBatarya kapasitesi 4.000 mAh";
    expect(validateClaims([claim], source, text, MODELS).rejected).toEqual(["price"]);
  });

  it("parfümün yan sürüm sayfası ana ürüne yazılmaz", () => {
    const name = "Lancome La Vie Est Belle";
    const page = { ...source, title: "La Vie est Belle L'Extrait Lancôme perfume" };
    const claim = compare("kalıcı", "lasts all day on clothes", name);
    const text = "La Vie est Belle L'Extrait\nIt lasts all day on clothes.";
    expect(validateClaims([claim], page, text, [name]).rejected).toEqual(["wrong_model"]);
    expect(mentionsModel(name, "La Vie Est Belle EDP yorum")).toBe(true);
  });

  it("takma ad kimliği değiştiremez ama farklı yazımı tanır", () => {
    const name = "The North Face 1996 Nuptse";
    expect(sameIdentity(name, "1996 Retro Nuptse")).toBe(true);
    expect(sameIdentity(name, "1992 Nuptse")).toBe(false);
    expect(sameIdentity("iPhone 16", "iPhone 16 Pro")).toBe(false);
    const page = { ...source, title: "1996 Retro Nuptse Jacket" };
    const claim = compare("700 fill", "insulated with 700 fill down", name);
    const text = "1996 Retro Nuptse\nIt is insulated with 700 fill down.";
    const aliases = { [name]: ["1996 Retro Nuptse"] };
    expect(validateClaims([claim], page, text, [name]).claims).toHaveLength(0);
    expect(validateClaims([claim], page, text, [name], aliases).claims).toHaveLength(1);
  });

  it("karşılaştırma cümlesi iki tarafın kanıtını ister", () => {
    const claim = (id: string, entity: string, value: string) => ({
      id,
      sourceId: "s1",
      entity,
      attribute: "batarya",
      value,
      quote: value,
      kind: "spec" as const,
    });
    const claims = new Map([
      ["c1", claim("c1", MODELS[0] as string, "4000 mAh")],
      ["c2", claim("c2", MODELS[1] as string, "4100 mAh")],
    ]);
    const text = "Galaxy S25 bataryası Galaxy S24'ten daha büyük.";
    const sentence = (claimIds: string[]) => ({ text, claimIds, inference: false });
    expect(validateSentence(sentence(["c2"]), claims, MODELS)).toBe("wrong_entity_evidence");
    expect(validateSentence(sentence(["c1", "c2"]), claims, MODELS)).toBeNull();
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

  it("üretici alan adı Türkçe harf ve ürün ailesiyle tanınır", () => {
    expect(tierOf("ikea.com.tr", ["IKEA Markus"])).toBe("manufacturer");
    expect(tierOf("arcelik.com.tr", ["Arçelik çamaşır makinesi"])).toBe("manufacturer");
    expect(tierOf("apple.com", ["iPhone 16"])).toBe("manufacturer");
    expect(tierOf("thenorthface.com", ["The North Face 1996 Nuptse"])).toBe("manufacturer");
    expect(tierOf("apple.com", ["Samsung Galaxy S24"])).toBe("other");
    expect(mentionsModel("IKEA Markus", "ikea markus koltuk")).toBe(true);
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

  it("model kodları kişisel veri sayılmaz; kimlik/IBAN model koduyla birlikte de engellenir (0279)", () => {
    const rewritten =
      "Dyson V8 Absolute ve Philips 3000 Serisi XC3131 dikey şarjlı süpürgelerinin emiş gücü, batarya ömrü, filtreleme ve kullanım kolaylığı açısından karşılaştırması";
    expect(isResearchable(rewritten)).toBe(true);
    expect(isResearchable("Sony WH-1000XM5 mi WH-1000XM4 mü?")).toBe(true);
    expect(isResearchable("Sony WH-1000XM5 mi WH-1000XM4 mü? tc 123 456 789 01")).toBe(false);
    expect(isResearchable(`${rewritten} iban TR33 0006 1005 1978 6457 8413 26`)).toBe(false);
    expect(safeQueries(["philips xc3131 emiş gücü", "philips xc3131 seri no 123456"])).toEqual([
      "philips xc3131 emiş gücü",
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
      sentences: [
        { text: "S25 bataryası biraz daha büyük.", claimIds: ["c1", "c2"], inference: false },
        { text: "9999 mAh.", claimIds: ["c1"], inference: false },
      ],
    };
  });

  it("olaylar gerçek adımları izler; uydurma sayı rapora girmez; maliyet yazılır", async () => {
    const events: ResearchEvent[] = [];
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
        onEvent: (e) => events.push(e),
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
    expect(events.map((e) => e.type)).toEqual(
      expect.arrayContaining(["plan", "query", "source_read", "text", "claims", "done"]),
    );
    // Kayıtlı rapor, akan metnin birebir kendisidir.
    expect(events.flatMap((e) => (e.type === "text" ? [e.text] : []))).toEqual([
      "S25 bataryası biraz daha büyük.",
    ]);
    expect(result.stats.usdMicros).toBeGreaterThan(0);
    expect(ledger.spentToday()).toBe(result.stats.usdMicros);
  });

  const deps = (writer: LlmClient) => ({
    writer,
    reader: model,
    search: fixedUrlProvider(["https://a.com/s24", "https://b.com/s25"]),
    readPage: async () => ({ ok: false as const, reason: "x" }),
    ledger: memoryLedger(),
  });
  const planned = (over: Record<string, unknown>) =>
    fake(() => ({ criteria: ["a"], entities: ["Bosch"], queries: ["bosch yorum"], ...over }));

  it("plan modeli araştırma gerekmiyor derse koşu başlamaz", async () => {
    const result = await runResearch(
      { question: "siyah elbise var mı", depth: "auto" },
      deps(planned({ depth: "none" })),
    );
    expect(result).toEqual({ status: "skipped", reason: "not_needed" });
  });

  it("model verilmemişse adayları arama sonuçlarından bulur; uydurulan model alınmaz", async () => {
    const hits = [
      {
        url: "https://a.com/x",
        title: "Tefal X-Force 9 ve Shark Stratos incelemesi",
        snippet: "Tefal X-Force 9 ile Shark Stratos evcil hayvan tüyünde denendi. ".repeat(6),
        date: null,
      },
    ];
    const writer = fake(() => ({
      depth: "full",
      discover: true,
      brands: ["Tefal", "Shark"],
      criteria: ["tüy toplama"],
      queries: ["tefal shark dikey süpürge evcil hayvan"],
    }));
    const reader = fake((request) =>
      request.systemInstruction.includes("ürün modellerini seç")
        ? { models: ["Tefal X-Force 9", "Shark Stratos", "Dyson V15", "Shark Hayali 3000"] }
        : { claims: [] },
    );
    const plans: string[][] = [];
    const result = await runResearch(
      { question: "Tefal mi Shark mı almalıyım dikey süpürge", depth: "auto" },
      {
        ...deps(writer),
        reader,
        search: { ...fixedUrlProvider([]), search: async () => hits },
        onEvent: (e) => e.type === "plan" && plans.push([...e.entities]),
      },
    );
    expect(plans.at(-1)).toEqual(["Tefal X-Force 9", "Shark Stratos"]);
    // Doğrulanmış tek cümle yoksa araştırma tamamlanmış sayılmaz.
    expect(result).toMatchObject({ status: "failed", reason: "no_answer" });
  });

  it("istenen markadan aday çıkmazsa o marka için ayrıca arar", async () => {
    const hit = (url: string, title: string) => ({
      url,
      title,
      snippet: `${title} ayrıntılı kahve makinesi incelemesi. `.repeat(6),
      date: null,
    });
    const searched: string[] = [];
    const plans: string[][] = [];
    const writer = fake(() => ({
      depth: "full",
      discover: true,
      brands: ["Philips", "Arçelik"],
      category: "kahve makinesi",
      criteria: ["tat"],
      queries: ["kahve makinesi inceleme"],
    }));
    const reader = fake((request) => {
      if (!request.systemInstruction.includes("ürün modellerini seç")) return { claims: [] };
      return request.input.includes("Arçelik Telve 3300")
        ? { models: ["Arçelik Telve 3300"] }
        : { models: ["Philips L'or 9012"] };
    });
    const search = {
      ...fixedUrlProvider([]),
      search: async (queries: readonly string[]) => {
        searched.push(...queries);
        return queries.some((q) => q.startsWith("Arçelik"))
          ? [hit("https://b.com/y", "Arçelik Telve 3300")]
          : [hit("https://a.com/x", "Philips L'or 9012")];
      },
    };
    await runResearch(
      { question: "Philips mi Arçelik mi kahve makinesi", depth: "auto" },
      {
        ...deps(writer),
        reader,
        search,
        onEvent: (e) => e.type === "plan" && plans.push([...e.entities]),
      },
    );
    expect(searched).toContain("Arçelik kahve makinesi modelleri");
    expect(plans.at(-1)).toEqual(["Philips L'or 9012", "Arçelik Telve 3300"]);
  });

  it("takip sorusu önceki kanıttan cevaplanır, arama yapmaz", async () => {
    const claim = {
      id: "c1",
      sourceId: "s1",
      entity: MODELS[0] as string,
      attribute: "batarya",
      value: "4000 mAh",
      quote: "batarya 4000 mAh",
      kind: "spec" as const,
    };
    const writer = fake((request) => {
      if (request.systemInstruction.includes("araştırma planına")) {
        return { reuse: true, depth: "light", intro: "pil durumunu" };
      }
      if (request.systemInstruction.includes("Katı bir doğrulayıcısın")) {
        return { results: [{ index: 0, supported: true }] };
      }
      return {
        sentences: [{ text: "Pili 4000 mAh.", claimIds: ["c1"], inference: false }],
      };
    });
    const result = await runResearch(
      {
        question: "peki pili nasıl?",
        depth: "auto",
        prior: { question: "S24 mü S25 mi", entities: MODELS, claims: [claim], sources: [source] },
      },
      deps(writer),
    );
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(result.stats.searchRequests).toBe(0);
    expect(result.report.verdict).toHaveLength(1);
  });

  it("iptal edilen koşu model çağırmadan biter", async () => {
    const result = await runResearch(
      { question: "Samsung S24 mü S25 mi?", depth: "full" },
      { ...deps(model), cancelled: () => true },
    );
    expect(result).toMatchObject({ status: "failed", reason: "cancelled" });
  });

  it("kapsam denetiminin istediği hedefli ek aramayı yapar", async () => {
    const queries: string[][] = [];
    const writer = fake((request) =>
      request.systemInstruction.includes("kapsamını denetliyorsun")
        ? { gaps: MODELS.map((m) => ({ about: m, query: `${m} kamera review` })) }
        : { depth: "full", criteria: ["kamera"], entities: MODELS, queries: ["s24 s25 specs"] },
    );
    await runResearch(
      { question: "Samsung Galaxy S24 mü S25 mi?", depth: "auto" },
      {
        ...deps(writer),
        reader: writer,
        search: {
          ...fixedUrlProvider([]),
          search: async (asked: readonly string[]) => {
            queries.push([...asked]);
            return [];
          },
        },
      },
    );
    expect(queries).toHaveLength(2);
    expect(queries[1]).toEqual(MODELS.map((m) => `${m} kamera review`));
  });

  it("takip sorusunda eski kanıt yetmezse yeniden arar", async () => {
    let searched = 0;
    const writer = fake((request) =>
      request.systemInstruction.includes("araştırma planına")
        ? { reuse: true, depth: "light", queries: ["s24 kamera"] }
        : { verdict: [], sections: [], unknowns: [] },
    );
    const claim = {
      id: "c1",
      sourceId: "s1",
      entity: MODELS[0] as string,
      attribute: "batarya",
      value: "4000 mAh",
      quote: "batarya 4000 mAh",
      kind: "spec" as const,
    };
    await runResearch(
      {
        question: "peki kamerası nasıl?",
        depth: "auto",
        prior: { question: "S24 mü S25 mi", entities: MODELS, claims: [claim], sources: [source] },
      },
      {
        ...deps(writer),
        search: {
          ...fixedUrlProvider([]),
          search: async () => {
            searched += 1;
            return [];
          },
        },
      },
    );
    expect(searched).toBeGreaterThan(0);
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

  describe("benzerini arama (karar 0348)", () => {
    const ask = "Acme Court benzeri ayakkabılar hangileri?";
    const names = ["Bolt Retro", "Cord Street"];
    const brief = {
      question: ask,
      depth: "full" as const,
      focus: "alternatives" as const,
      reference: "Acme Court",
      directive: directiveFromMove({
        question: ask,
        depth: "full",
        focus: "alternatives",
        reference: "Acme Court",
        models: [],
        criteria: ["malzeme"],
        queries: ["Acme Court benzeri ayakkabı"],
        constraints: {
          category: "ayakkabı",
          brands: ["Acme"],
          budgetMin: null,
          budgetMax: null,
          requirements: [],
        },
      }) as Directive,
    };
    const page = (name: string) => `${name} inceleme. ${name} üst yüzeyi deri malzeme. `.repeat(6);
    const hits = ["Acme Court", ...names].map((name) => ({
      url: `https://${name.split(" ")[0]?.toLowerCase()}.com/x`,
      title: name,
      snippet: page(name),
      date: null,
    }));
    const reader = fake((request) => {
      if (request.systemInstruction.includes("ürün modellerini seç")) {
        return { models: ["Acme Court Low", ...names] };
      }
      const name = hits.find((h) => request.input.includes(`Başlık: ${h.title}`))?.title ?? "";
      return {
        claims: [
          {
            entity: name,
            attribute: "malzeme",
            value: "deri",
            quote: `${name} üst yüzeyi deri malzeme`,
            kind: "spec",
          },
        ],
      };
    });
    const writer = fake((request) => {
      if (request.systemInstruction.includes("Katı bir doğrulayıcısın")) {
        return { results: [0, 1, 2].map((index) => ({ index, supported: true })) };
      }
      const known = [...request.input.matchAll(/^(c\d+) \| ([^|]+) \|/gm)];
      return {
        sentences: known.map((m) => ({
          text: `${m[2]?.trim()} deri malzeme kullanıyor.`,
          claimIds: [m[1]],
          inference: false,
        })),
      };
    });
    const run = async (over: Record<string, unknown> = {}) => {
      const events: ResearchEvent[] = [];
      const result = await runResearch(brief, {
        ...deps(writer),
        reader,
        search: { ...fixedUrlProvider([]), search: async () => hits },
        onEvent: (e) => events.push(e),
        ...over,
      });
      return { events, result };
    };

    it("örnek ürün aday değildir ama tanıtılır; ayrı plan çağrısı yapılmaz", async () => {
      const { events, result } = await run();
      if (result.status !== "ok") throw new Error(JSON.stringify(result));
      expect(result.plan.entities).toEqual(names);
      const texts = events.flatMap((e) => (e.type === "text" ? [e.text] : []));
      expect(texts[0]).toBe("Acme Court deri malzeme kullanıyor.");
      expect(texts).toEqual(
        [result.report.verdict, ...result.report.sections.map((x) => x.sentences)].map((part) =>
          part.map((x) => x.text).join(" "),
        ),
      );
    });

    it("katalogda karşılığı olan aday öne geçer, kimlikleri saklanır", async () => {
      const { result } = await run({
        matchCatalog: async (model: string) => (model === "Cord Street" ? [7] : []),
      });
      if (result.status !== "ok") throw new Error(JSON.stringify(result));
      expect(result.plan.entities).toEqual(["Cord Street", "Bolt Retro"]);
      expect(result.plan.products).toMatchObject({ "Cord Street": [7], "Bolt Retro": [] });
    });

    it("sonradan kesilse de yayımlanan bölüm geçerlidir ve eksik olduğu bilinir", async () => {
      const { events, result } = await run({
        reader: {
          ...reader,
          generateJson: async (request: LlmJsonRequest) => {
            if (request.systemInstruction.includes("ürün modellerini seç")) {
              throw new Error("timeout");
            }
            return reader.generateJson(request);
          },
        },
      });
      if (result.status !== "ok") throw new Error(JSON.stringify(result));
      expect(events.filter((e) => e.type === "text")).toHaveLength(1);
      expect(result.report.partial).toBe(true);
    });
  });
});
