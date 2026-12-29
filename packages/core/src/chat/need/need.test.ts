import { describe, expect, it } from "vitest";
import type { LlmClient, LlmJsonRequest } from "../../llm/client.ts";
import type { SearchIntent } from "../contract.ts";
import {
  GeminiChatInterpreter,
  type InterpretRequest,
  interpretTurn,
  type UserInput,
} from "../interpreter.ts";
import { chatCapabilities } from "./capabilities.ts";
import {
  type Capability,
  groundedReply,
  HONEST_TEXT,
  isNeedRoutingEnabled,
  isNeedRoutingPublic,
  needInstructions,
} from "./need.ts";

const USAGE = { inputTokens: 1, outputTokens: 1, thoughtTokens: 0, totalTokens: 2 };
const SHOES: SearchIntent = {
  query: "koşu ayakkabısı",
  category: null,
  brand: null,
  excludeBrands: [],
  colors: [],
  size: null,
  priceMin: null,
  priceMax: null,
  attributes: {},
  sort: null,
};

function client(value: unknown): LlmClient & { requests: LlmJsonRequest[] } {
  const requests: LlmJsonRequest[] = [];
  return {
    modelVersion: "test",
    requests,
    async generateJson(request, options) {
      requests.push(request);
      options?.onCall?.({ modelVersion: "test", httpStatus: 200, usage: USAGE });
      return { value, usage: USAGE, modelVersion: "test" };
    },
  };
}

const BASE: Capability[] = ["catalog_search", "general_guidance", "web_research"];
function request(text: string, extra: Partial<InterpretRequest> = {}): InterpretRequest {
  const input: UserInput = extra.input ?? { kind: "text", text };
  return {
    messages: [{ role: "user", kind: "text", text }],
    currentIntent: null,
    pendingQuestion: null,
    clarifyCount: 0,
    capabilities: BASE,
    ...extra,
    input,
  };
}
const search = (query: string | null, need: string, message = "Bakıyorum.") => ({
  need,
  action: "search",
  message,
  question: null,
  intent: { reset: false, clear: false, remove: [], query },
});
const reply = (need: string, message: string) => ({
  need,
  action: "reply",
  message,
  question: null,
  intent: null,
});
async function run(value: unknown, req: InterpretRequest) {
  const outcome = await interpretTurn(new GeminiChatInterpreter(client(value)), req);
  if (outcome.kind !== "turn") throw new Error(outcome.code);
  return outcome;
}

describe("bayrak ve yetenekler (karar 0344)", () => {
  it("bayrak tek başına kimseye açmaz; `*` genel yayındır", () => {
    expect(isNeedRoutingEnabled(1, { CHAT_NEED_ROUTING: "on" })).toBe(false);
    const pilot = { CHAT_NEED_ROUTING: "on", CHAT_NEED_ROUTING_USERS: "1, 7" };
    expect(isNeedRoutingEnabled(7, pilot)).toBe(true);
    expect(isNeedRoutingEnabled(2, pilot)).toBe(false);
    expect(isNeedRoutingPublic(pilot)).toBe(false);
    expect(isNeedRoutingPublic({ ...pilot, CHAT_NEED_ROUTING_USERS: "*" })).toBe(true);
  });

  it("misafir, kayıtlı ve pilot hesap yalnız gerçekten açık olanı görür", () => {
    const env = {
      CHAT_DISCOVERY_ENABLED: "true",
      CHAT_IMAGE_ENABLED: "true",
      CHAT_LINK_ENABLED: "true",
      CHAT_LINK_USERS: "*",
      CHAT_LIVE_SEARCH: "on",
      CHAT_LIVE_USERS: "*",
      LIVE_SHOPPING_ENABLED: "true",
      LIVE_SHOPPING_LEGAL_APPROVED: "true",
      SERPAPI_API_KEY: "a".repeat(64),
      CHAT_SECONDHAND: "on",
      CHAT_SECONDHAND_USERS: "1",
    };
    expect(chatCapabilities({ kind: "guest" }, env)).toEqual(["catalog_search"]);
    const user = chatCapabilities({ kind: "user", userId: 2, researchAvailable: true }, env);
    expect(user).toContain("web_product_search");
    expect(user).toContain("web_research");
    expect(user).not.toContain("second_hand_listings");
    const pilot = chatCapabilities({ kind: "user", userId: 1, researchAvailable: false }, env);
    expect(pilot).toContain("second_hand_listings");
    expect(pilot).not.toContain("web_research");
    // Sağlayıcı kapısı kapanınca iki canlı yetenek de listeden düşer.
    const off = chatCapabilities(
      { kind: "user", userId: 1, researchAvailable: false },
      { ...env, LIVE_SHOPPING_ENABLED: "false" },
    );
    expect(off).not.toContain("web_product_search");
    expect(off).not.toContain("second_hand_listings");
  });

  it("talimat yeteneğe göre kurulur", () => {
    expect(needInstructions(BASE)).toContain("ikinci el ilanlara bakamadığını söyle");
    expect(needInstructions([...BASE, "second_hand_listings"])).not.toContain(
      "ikinci el ilanlara bakamadığını söyle",
    );
  });
});

describe("istek", () => {
  it("`need` ilk alandır, `reply` yalnız yönlendirme açıkken vardır; model çağrısı tektir", async () => {
    const on = client(reply("conversation", "Rica ederim."));
    await interpretTurn(new GeminiChatInterpreter(on), request("teşekkürler"));
    const schema = on.requests[0]?.schema as {
      properties: { action: { enum: string[] } };
      required: string[];
    };
    expect(Object.keys(schema.properties)[0]).toBe("need");
    expect(schema.properties.action.enum).toContain("reply");
    expect(on.requests).toHaveLength(1);
    expect(on.requests[0]?.systemInstruction).not.toContain("Yalnızca iki eylem var");
    expect(on.requests[0]?.input).toContain("capabilities");

    const off = client(reply("conversation", "Rica ederim."));
    const { capabilities: _off, ...legacy } = request("teşekkürler");
    const outcome = await interpretTurn(new GeminiChatInterpreter(off), legacy);
    const offSchema = off.requests[0]?.schema as { properties: Record<string, unknown> };
    expect(offSchema.properties.need).toBeUndefined();
    expect(off.requests[0]?.systemInstruction).toContain("Yalnızca iki eylem var");
    expect(off.requests[0]?.input).not.toContain("capabilities");
    expect(outcome).toMatchObject({ source: "fallback", turn: { action: "search" } });
  });
});

describe("niyet ile eylem uyumu", () => {
  it("ürün istemeyen niyette `search` aramaya dönmez, modelin cevabı korunur", async () => {
    const out = await run(
      search("oled qled farkları", "information", "OLED'de her piksel kendi ışığını üretir."),
      request("OLED ile QLED farkı nedir"),
    );
    expect(out.turn).toEqual({
      action: "reply",
      message: "OLED'de her piksel kendi ışığını üretir.",
      need: "information",
    });
  });

  it("desteklenmeyen işte çelişkili `search`/`clarify` yanlış vaat göstermez", async () => {
    const out = await run(
      search("uçak bileti", "unsupported", "Uçuşları listeliyorum."),
      request("uçak bileti al"),
    );
    expect(out.turn).toMatchObject({ action: "reply", message: HONEST_TEXT.cannot });
  });

  it("ikinci el: yetenek yoksa arama yok, varsa arama sürer", async () => {
    const value = search("iphone 13", "second_hand");
    const text = "ikinci el iphone 13";
    expect((await run(value, request(text))).turn.action).toBe("reply");
    const pilot = request(text, { capabilities: [...BASE, "second_hand_listings"] });
    expect((await run(value, pilot)).turn.action).toBe("search");
    // Model ürünü anlayıp yine de `reply` dediyse ilan araması kaybolmaz.
    expect((await run(reply("second_hand", "Bakamıyorum."), pilot)).turn.action).toBe("search");
  });

  it("ürün niyeti aynen aranır; `reply` ile gelen geçerli sorgu kaybolmaz", async () => {
    const req = request("siyah bot");
    expect((await run(search("siyah bot", "product_search"), req)).turn.action).toBe("search");
    const odd = { ...search("siyah bot", "product_search"), action: "reply" };
    expect((await run(odd, req)).turn.action).toBe("search");
  });

  it("niyet bildirilmediyse tur değişmez", async () => {
    expect((await run(search("bot", "bilinmeyen"), request("bot"))).turn.action).toBe("search");
  });
});

describe("model cevabı yokken ham mesaj koşulsuz aranmaz", () => {
  const categoryOf = (text: string) => (text.includes("ayakkabı") ? "giyim/ayakkabi" : null);
  const blocked = (req: InterpretRequest, reason: "daily_cap" | "turn_limit" = "daily_cap") =>
    interpretTurn(new GeminiChatInterpreter(client(null)), req, {
      modelAllowed: false,
      blockedReason: reason,
    });

  it("tavan dolu + belirsiz niyet: dürüst cevap", async () => {
    const out = await blocked(request("Antalya'da 1+0 daire", { categoryOf }));
    expect(out).toMatchObject({
      calls: [],
      turn: { action: "reply", message: HONEST_TEXT.unavailable },
    });
  });

  it("tavan dolu + sözlüğün kesin tanıdığı ürün ya da süren aramada fiyat: arama sürer", async () => {
    const product = await blocked(request("siyah koşu ayakkabısı", { categoryOf }));
    expect(product).toMatchObject({ turn: { action: "search" } });
    const price = await blocked(request("3000 TL altı", { currentIntent: SHOES, categoryOf }));
    expect(price).toMatchObject({ turn: { action: "search", intent: { priceMax: 3000 } } });
    const question = await blocked(request("ayakkabı numarası nasıl ölçülür?", { categoryOf }));
    expect(question).toMatchObject({ turn: { action: "reply" } });
  });

  it("bozuk çıktı ve sorgusuz arama: dürüst cevap, ham mesaj aranmaz", async () => {
    const text = "Bu akşam Antalya'da hava nasıl olacak";
    const broken = await run({ action: "?" }, request(text, { currentIntent: SHOES }));
    expect(broken.turn).toMatchObject({ action: "reply", message: HONEST_TEXT.unclear });
    const empty = {
      ...search(null, "?"),
      intent: { reset: true, clear: false, remove: [], query: null },
    };
    const none = await run(empty, request(text, { currentIntent: SHOES }));
    expect(none.turn.action).toBe("reply");
  });

  it("kişisel veri süzgeci: modele gitmez, aranmaz, nedeni söylenir", async () => {
    const model = client(null);
    const out = await interpretTurn(
      new GeminiChatInterpreter(model),
      request("Telefonum 0532 123 45 67 beni arayın"),
    );
    expect(model.requests).toHaveLength(0);
    expect(out).toMatchObject({ turn: { action: "reply", message: HONEST_TEXT.filtered } });
  });
});

describe("groundedReply", () => {
  const evidence = {
    shown: ["Nike Downshifter — 2899 TL (Trendyol)"],
    userTexts: ["bütçem 3.000 TL"],
  };
  it("dayanaksız fiyat ve bağlantı cümlesi düşer, gerisi kalır", () => {
    expect(groundedReply("Nike 2.899 TL. Bir diğeri 1.200 TL.", evidence)).toBe("Nike 2.899 TL.");
    expect(groundedReply("3.000 TL bütçene uyar.", evidence)).toBe("3.000 TL bütçene uyar.");
    expect(groundedReply("Şuraya bak https://x.example", evidence)).toBeNull();
    expect(groundedReply("Uçak bileti alamıyorum. Havayoluna bakabilirsin.", evidence)).toBe(
      "Uçak bileti alamıyorum. Havayoluna bakabilirsin.",
    );
  });
});
