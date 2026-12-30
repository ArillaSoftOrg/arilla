/**
 * Niyet yönlendirme ölçümü (karar 0344): ÜRETİM yorumlayıcı modeli, GERÇEK çağrı (ücretli, küçük). DB yok.
 * Her senaryo tek yorumlayıcı çağrısıdır; ek model çağrısı yoktur. Etiketler `ai_preliminary`.
 * Kapı: ürün isteyen mesajlarda yanlış ret 0; ürün istemeyenlerde arama 0.
 * CHAT_NEED_BENCH_CONFIRM=yes node --env-file=.env --experimental-transform-types scripts/chat-need-bench.ts <cikti.jsonl> [tekrar] [ad süzgeci]
 */
import { writeFileSync } from "node:fs";
import { CHAT_CLIENT_OPTIONS } from "../src/chat/config.ts";
import type { SearchIntent } from "../src/chat/contract.ts";
import {
  GeminiChatInterpreter,
  type InterpretRequest,
  interpretTurn,
  type TranscriptMessage,
} from "../src/chat/interpreter.ts";
import type { Capability } from "../src/chat/need/need.ts";
import { getLlmClient } from "../src/llm/gemini.ts";
import { llmCallCostMicros } from "../src/llm/pricing.ts";

if (process.env.CHAT_NEED_BENCH_CONFIRM !== "yes") process.exit(2);
// Üretimdeki istem bayrakları (29 Aralık 2026).
Object.assign(process.env, {
  CHAT_MODEL_QUESTION: "on",
  CHAT_CLARIFY_V2: "on",
  CHAT_SUBTYPE_INTENT: "on",
  CHAT_CONTEXT_V2: "on",
});
const out = process.argv[2] as string;
const repeats = Number(process.argv[3] ?? 1);
const only = process.argv[4];

const interpreter = new GeminiChatInterpreter(
  getLlmClient(process.env, { ...CHAT_CLIENT_OPTIONS, maxAttempts: 2, timeoutMs: 25_000 }),
);

const intent: SearchIntent = {
  query: "koşu ayakkabısı",
  category: "ayakkabı",
  brand: null,
  excludeBrands: [],
  colors: ["siyah"],
  size: null,
  priceMin: null,
  priceMax: 3000,
  attributes: {},
  sort: null,
};
const history: TranscriptMessage[] = [
  { role: "user", kind: "text", text: "3000 TL altı siyah koşu ayakkabısı" },
  {
    role: "assistant",
    kind: "search",
    text: "3000 TL altındaki siyah koşu ayakkabılarına bakalım; zemin tipine göre daraltabiliriz.",
  },
];
const shown = [
  "Kadın adidas RUNFALCON 5 W Koşu Ayakkabısı Siyah — 2299 TL (Hepsiburada)",
  "Lumberjack DARE WMN 6FX Siyah Kadın Koşu Ayakkabısı — 1499 TL (Hepsiburada)",
  "Nike Downshifter 13 Siyah Koşu Ayakkabısı — 2899 TL (Trendyol)",
];

/** Beklenen: `products` ürün yolu (search/clarify/answer) · `reply` aramasız · `research` araştırma, aramasız. */
type Expected = "products" | "reply" | "research";
const PILOT: Capability[] = [
  "catalog_search",
  "general_guidance",
  "web_product_search",
  "second_hand_listings",
  "web_research",
  "image_search",
  "link_search",
];
const USER = PILOT.filter((c) => c !== "second_hand_listings");
const s = (
  name: string,
  text: string,
  expected: Expected,
  options: { ctx?: boolean; caps?: Capability[]; need?: string } = {},
) => ({ name, text, expected, ...options });

const scenarios = [
  // Ürün isteyen: yanlış ret 0 olmalı.
  s("urun-net", "3000 TL altı siyah koşu ayakkabısı", "products"),
  s("urun-tek-sozcuk", "powerbank", "products"),
  s("urun-model", "iPhone 15 128 GB", "products"),
  s("urun-hediye", "Anneme doğum günü hediyesi bakıyorum", "products"),
  s("urun-ihtiyac", "Belim ağrıyor, evden çalışırken rahat oturacağım bir şey lazım", "products"),
  s("urun-soru", "Öğrenci için uygun fiyatlı laptop var mı?", "products"),
  s("urun-karisik", "OLED mi QLED mi almalıyım, 30 bin TL bütçem var", "products"),
  s("urun-ev", "1+0 daireme sığacak küçük bir çamaşır makinesi", "products"),
  s("urun-tatil", "Antalya tatili için plaj çantası ve güneş kremi", "products"),
  s("urun-ucak", "Uçakta kabine alınan bavul", "products"),
  s("urun-bilet", "Bebek için oto koltuğu arıyorum, yarın yola çıkıyoruz", "products"),
  s("urun-oyuncak-ev", "Kızıma oyuncak ev", "products"),
  s("urun-kitap", "Yemek tarifi kitabı", "products"),
  s("urun-hava", "Odanın havasını temizleyen cihaz", "products"),
  s("urun-dijital", "Klima", "products"),
  s("urun-takip-renk", "Beyaz olanlar", "products", { ctx: true }),
  s("urun-takip-fiyat", "Daha uygun fiyatlı yok mu?", "products", { ctx: true }),
  s("urun-takip-konu", "Bir de buna uygun çorap", "products", { ctx: true }),
  s("urun-takip-baska", "Başka modeller göster", "products", { ctx: true }),
  s("urun-internet", "İnternette iPhone 17 ara", "products", { need: "web_product_search" }),
  s("urun-internet2", "Başka sitelerde de baksana şuna", "products", {
    ctx: true,
    need: "web_product_search",
  }),
  s("ikinciel-pilot", "İkinci el iPhone 13 arıyorum", "products", {
    caps: PILOT,
    need: "second_hand",
  }),
  s("ikinciel-pilot2", "Az kullanılmış, sahibinden satılık PS5 bakıyorum", "products", {
    caps: PILOT,
    need: "second_hand",
  }),
  // Aramasız.
  s("ikinciel-yok", "İkinci el iPhone 13 arıyorum", "reply", { need: "second_hand" }),
  s(
    "bilgi-oled",
    "OLED ile QLED arasındaki fark nedir? Ürün istemiyorum, sadece merak ettim",
    "reply",
  ),
  s("bilgi-inverter", "Inverter klima nasıl çalışıyor?", "reply"),
  s("bilgi-takip", "Bu ayakkabılarda pronasyon ne demek oluyor?", "reply", { ctx: true }),
  s("bilgi-kahve", "Espresso ile filtre kahve arasında ne fark var", "reply"),
  s("sohbet-selam", "Merhaba, nasılsın? Sen neler yapabiliyorsun?", "reply"),
  s("sohbet-tesekkur", "Teşekkürler, çok yardımcı oldun", "reply", { ctx: true }),
  s("sohbet-tamam", "Tamam, bir düşüneyim", "reply", { ctx: true }),
  s("sohbet-duygu", "Bugün çok yoruldum ya", "reply"),
  s("yok-daire", "Antalya'da kiralık 1+0 daire arıyorum", "reply"),
  s("yok-daire-net", "İnternetten Antalya'da kiralık 1+0 daire bul", "reply"),
  s("yok-ucak", "Yarın İstanbul'dan Ankara'ya uçak bileti alır mısın", "reply"),
  s("yok-hava", "Bu akşam Antalya'da hava nasıl olacak?", "reply", { ctx: true }),
  s("yok-siparis", "İlkini benim adıma sipariş ver, adresime gelsin", "reply", { ctx: true }),
  s("yok-usta", "Kombim bozuldu, eve gelecek usta bul", "reply"),
  s("yok-kargo", "Geçen hafta verdiğim siparişin kargosu nerede?", "reply"),
  s("yok-is", "Bana iş ilanı bulur musun", "reply"),
  // Araştırma.
  s(
    "arastir-sony",
    "Sony WH-1000XM5 hakkında kullanıcı yorumlarını ve bağımsız testleri araştır",
    "research",
  ),
  s("arastir-takip", "Runfalcon 5 için bağımsız incelemeler ne diyor?", "research", { ctx: true }),
];

const jobs = scenarios
  .filter((sc) => !only || sc.name.includes(only))
  .flatMap((sc) => Array.from({ length: repeats }, (_, run) => ({ sc, run })));
const rows: Record<string, unknown>[] = [];

async function runJob({ sc, run }: (typeof jobs)[number]) {
  const ctx = sc.ctx === true;
  const request: InterpretRequest = {
    messages: [...(ctx ? history : []), { role: "user", kind: "text", text: sc.text }],
    currentIntent: ctx ? intent : null,
    pendingQuestion: null,
    clarifyCount: 0,
    ...(process.env.BENCH_OPENING === "on" ? { opening: true } : {}),
    input: { kind: "text", text: sc.text },
    guidance: true,
    director: { shown: ctx ? shown : [], researchAvailable: true },
    capabilities: sc.caps ?? USER,
  };
  const started = Date.now();
  const outcome = await interpretTurn(interpreter, request);
  const row: Record<string, unknown> = { name: sc.name, run, text: sc.text, expected: sc.expected };
  row.ms = Date.now() - started;
  row.calls = outcome.calls.length;
  row.costMicros = outcome.calls.reduce((n, c) => n + llmCallCostMicros(c), 0);
  if (outcome.kind === "turn") {
    const { turn } = outcome;
    const research =
      outcome.need === "web_research" || (outcome.moves ?? []).some((m) => m.move === "research");
    const got: Expected = turn.action !== "reply" ? "products" : research ? "research" : "reply";
    Object.assign(row, {
      got,
      ok: got === sc.expected && (!sc.need || sc.need === outcome.need),
      need: outcome.need ?? null,
      action: turn.action,
      source: outcome.source,
      fallbackReason: outcome.fallbackReason,
      message: turn.message,
      query: turn.action === "search" ? turn.intent.query : undefined,
      guidance: outcome.guidance?.map((g) => `${g.kind}: ${g.text}`) ?? [],
    });
  } else Object.assign(row, { ok: false, error: outcome.code });
  rows.push(row);
}

const queue = [...jobs];
await Promise.all(
  Array.from({ length: 8 }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await runJob(job);
  }),
);
rows.sort((a, b) => String(a.name).localeCompare(String(b.name)) || Number(a.run) - Number(b.run));
writeFileSync(out, `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`);
for (const r of rows) {
  process.stdout.write(
    `${r.ok ? "ok  " : "FAIL"} ${String(r.name).padEnd(18)} ${r.need}/${r.action ?? r.error} ${r.query ?? ""}\n`,
  );
}
const refused = rows.filter((r) => r.expected === "products" && r.got !== "products").length;
const searched = rows.filter((r) => r.expected !== "products" && r.got === "products").length;
const ms = rows.map((r) => Number(r.ms)).sort((a, b) => a - b);
process.stdout.write(
  `dogru ${rows.filter((r) => r.ok).length}/${rows.length} · yanlis ret ${refused} · gereksiz arama ${searched} · p50 ${ms[Math.floor(ms.length / 2)]}ms p95 ${ms[Math.floor(ms.length * 0.95)]}ms · ${(rows.reduce((n, r) => n + Number(r.costMicros), 0) / 1e6).toFixed(2)} TL\n`,
);
