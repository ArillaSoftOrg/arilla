/**
 * Araştırma yönlendiricisi (karar 0275): sohbetin TAMAMINA bakarak tek karar verir — soru sor,
 * araştır ya da normal arama. Aynı çağrı araştırma planını da üretir. Saf: model dışarıdan verilir.
 */
import type { LlmJsonRequest } from "../llm/client.ts";
import { queryContentIneligibility } from "../search/interpretation-eligibility.ts";
import { normalizeQueryText } from "../search/normalize.ts";
import { sameIdentity } from "./claims.ts";
import { groundEntities } from "./entities.ts";
import type {
  Directive,
  Evidence,
  ResearchConstraints,
  ResearchContext,
  ResearchFocus,
  ResearchPlan,
} from "./types.ts";

const str = { type: "string" } as const;
const bool = { type: "boolean" } as const;
const list = (items: unknown) => ({ type: "array", items }) as const;
const object = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
});

export const DIRECTOR_SYSTEM = `Türkiye'deki bir alışveriş danışmanısın. Sohbetin TAMAMINA (mesajlar, bilinen koşullar,
gösterilen ürünler, önceki araştırma) bakıp son mesajı tek bir karara ve gerekiyorsa araştırma planına çevir.

Karar (TEK sorumlu sensin: kataloğun ve sohbet hafızasının yettiği yerde haricî araştırma başlatma)
- Önce eldeki kanıta bak: "Gösterilen ürünler" (başlık, fiyat, mağaza), bilinen koşullar (bütçe, marka,
  tercihler) ve önceki araştırma. Bunlar soruyu cevaplamaya ya da ürünleri karşılaştırmaya YETİYORSA
  haricî araştırma gerekmez. Başlıktaki ve satıcı açıklamasındaki bilgi bağımsız ölçüm değildir; kullanıcı
  bağımsız doğrulama istemiyorsa katalogdaki bilgiyle, koşullu ve açık dille cevaplanır.
- depth: "none" = haricî araştırma gerekmiyor: ürün listeleme/filtreleme, bütçe ya da tercih güncelleme,
  daha ucuz/farklı alternatif arama, gösterilen ürünler hakkında soru ya da katalog bilgisiyle yapılabilen
  karşılaştırma, genel teknik bilgi sorusu, selamlaşma/teşekkür.
  "light" / "full" YALNIZ şu durumlarda: (a) kullanıcı haricî, güncel ya da bağımsız bilgi istiyor
  (inceleme, test sonucu, kullanıcı deneyimi, uzman görüşü); (b) soruyu cevaplamak için gereken kanıt
  katalogda ve sohbette yok ve genel bilgiyle de güvenle cevaplanamaz. "light" = tek ürün hakkında tek
  soru; "full" = birden çok ürün ya da tavsiye için bağımsız kaynak gerekiyorsa.
  Bir ürün adı/tarifi yazmak ya da sonucu daraltmak düz aramadır: "none". Süren araştırmanın zaten
  kapsadığı bir ekleme de "none"dur. Yeni koşul (bütçe, marka, kullanım) aramayı günceller: "none";
  bağımsız bir değerlendirme isteniyorsa araştır.
- reason: kararın tek kısa teknik gerekçesi (en fazla 120 karakter; kullanıcı mesajını yineleme).
- clarify: kullanıcıya sorulacak tek kısa soru ("sen" diliyle) ya da boş. depth "none" ise boş. YALNIZ cevap tavsiyeyi kökten
  değiştirecekse ve araştırarak ya da makul bir varsayımla kapatılamıyorsa sor. Her eksik bilgi soru
  nedeni değildir. Sohbette ya da bilinen koşullarda yanıtı olan şeyi ASLA sorma; bir kez sorduğunu
  yineleme. Kullanıcı model bilmediğini, fark etmediğini ya da seçimi sana bıraktığını söylediyse model
  sorma: uygun modelleri sen bul. Sorulan soru sayısı 2 ise sorma, araştır.
- options: soru birkaç net seçenekten biriyle yanıtlanabiliyorsa kısa seçenek metinleri (sayısını sen
  belirle, en fazla 6); açık uçlu soruda boş liste. Seçenek vermek zorunlu değildir.

Koşullar (sohbetin tümünden; kullanıcının söylediklerini kaybetme, söylemediğini uydurma)
- category: aranan ürün türü ya da boş. brands: kullanıcının istediği ya da kıyasladığı markalar.
- budgetMin / budgetMax: TL, yoksa 0. requirements: kullanım koşulları ve tercihler (kısa ifadeler).
- newTopic: son mesaj öncekinden bağımsız yeni bir alışveriş konusu açıyorsa true.

Plan (clarify boşsa)
- question: koşulları içeren, tek başına anlaşılır araştırma sorusu (en fazla 400 karakter). Ad,
  adres ve kişisel bilgi yazma.
- goal: tek cümlelik amaç. criteria: kararı belirleyen 3-4 ölçüt, önem sırasıyla, en fazla 4 sözcük;
  incelemelerde yanıtı bulunabilecek şeyler. Fiyat, stok, garanti ve servis ölçüt yapma.
- discover: belirli model adı yoksa ya da yalnız marka/tür verildiyse true: modeller aramayla bulunur.
- entities: YALNIZ sohbette adı geçen ürün modelleri (marka + model, sorudaki kadar kısa); discover
  true ise boş.
- queries: 4-5 kısa arama sorgusu (Türkçe ve İngilizce karışık). discover true ise sorgular istenen
  tür, marka ve koşula uyan güncel modelleri bulsun; değilse üretici sayfası, bağımsız inceleme ve
  kullanıcı deneyimini hedeflesin. Sorguya kişi adı, adres ve kişisel bilgi
  yazma: yalnız ürün, marka ve özellik.
- aliases: her entity için üretici sayfasında geçen resmi adlar (aynı model).
- reply: kullanıcıya şimdi ne yapacağını söyleyen tek doğal cümle ("sen" diliyle). Hitap ve isim yok;
  önceki mesajlardaki giriş kalıbını yineleme. clarify doluysa boş.
- intro: araştırılan şeyi anlatan kısa ad öbeği.
- reuse: "Önceki araştırma" verildiyse ve sorulan konu hakkında eldeki bilgiler HER ürün için yeterliyse
  ve koşullar değişmediyse true.`;

export const DIRECTOR_SCHEMA = object({
  depth: { type: "string", enum: ["none", "light", "full"] },
  clarify: str,
  options: list(str),
  category: str,
  brands: list(str),
  budgetMin: { type: "number" },
  budgetMax: { type: "number" },
  requirements: list(str),
  newTopic: bool,
  question: str,
  goal: str,
  criteria: list(str),
  discover: bool,
  entities: list(str),
  queries: list(str),
  aliases: list(object({ entity: str, names: list(str) })),
  reply: str,
  intro: str,
  reuse: bool,
  reason: str,
});

/**
 * Karar 0344: soru bir ürünle değil bir teknoloji, özellik ya da olguyla ilgiliyse araştırmanın konusu odur. Konu,
 * ürün modeli gibi alıntı doğrulamasından geçer; uydurma ürün adayı aranmaz.
 */
export const TOPIC_SYSTEM = `

- topic: soru ürün seçmek ya da belirli modelleri değerlendirmek değil de bir teknolojiyi, özelliği, malzemeyi ya da
  olguyu öğrenmekse konunun kaynaklarda geçen en kısa ayırt edici adı (1-3 sözcük; sorudaki yazımla). Bu durumda
  discover false, entities boş; queries konunun kendisini bağımsız test, uzman ve kullanıcı deneyimi kaynaklarında
  arasın. Diğer durumlarda boş.
- topicNames: topic doluysa aynı konunun kaynaklarda kullanılan diğer adları (İngilizcesi ve yaygın kısaltması dahil,
  en fazla 4); farklı ya da yalnız ilişkili bir konuyu yazma. Yoksa boş liste.`;

const TOPIC_SCHEMA = object({
  ...DIRECTOR_SCHEMA.properties,
  topic: str,
  topicNames: list(str),
});

const strings = (value: unknown, max: number): string[] =>
  Array.isArray(value)
    ? value
        .filter((v): v is string => typeof v === "string" && v.trim() !== "")
        .map((v) => v.trim())
        .slice(0, max)
    : [];

const text = (value: unknown, max: number): string =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

const amount = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : null;

/** Servise gidecek sorgu: kişisel veri/hassas içerik süzgecinden geçmeyen atılır. */
export function safeQueries(queries: readonly string[]): string[] {
  // Süzgeç normalize biçime bakar; sorgu yazıldığı gibi gider (Türkçe küçültme "IZ862" → "ız862").
  return queries
    .map((q) => q.replace(/\s+/g, " ").trim())
    .filter((q) => queryContentIneligibility(normalizeQueryText(q)) === null)
    .slice(0, 5);
}

/**
 * Kullanıcının koşulları turlar arasında kaybolmaz: modelin bu turda vermediği alan, bilinen niyetten
 * ya da (konu aynıysa) önceki araştırmadan gelir.
 */
export function mergeConstraints(
  next: ResearchConstraints,
  known: Partial<ResearchConstraints> | undefined,
  previous: ResearchConstraints | undefined,
  newTopic: boolean,
): ResearchConstraints {
  const older = newTopic ? undefined : previous;
  const pick = <T>(...values: (T | null | undefined)[]): T | null =>
    values.find((v) => v !== null && v !== undefined && v !== "") ?? null;
  const many = (...values: (string[] | undefined)[]) => values.find((v) => v?.length) ?? [];
  return {
    category: pick(next.category, known?.category, older?.category),
    brands: many(next.brands, known?.brands, older?.brands),
    budgetMin: pick(next.budgetMin, known?.budgetMin, older?.budgetMin),
    budgetMax: pick(next.budgetMax, known?.budgetMax, older?.budgetMax),
    requirements: many(next.requirements, older?.requirements),
  };
}

export function describeConstraints(c: ResearchConstraints): string {
  return [
    c.category ? `tür: ${c.category}` : "",
    c.brands.length > 0 ? `marka: ${c.brands.join(", ")}` : "",
    c.budgetMin ? `en az ${c.budgetMin} TL` : "",
    c.budgetMax ? `en fazla ${c.budgetMax} TL` : "",
    c.requirements.length > 0 ? `koşullar: ${c.requirements.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("; ");
}

/** Ürün başına eldeki özellik adları: model yeniden aramaya buna bakarak karar verir. */
const held = (prior: Evidence) =>
  prior.entities
    .map((entity) => {
      const known = new Set(
        prior.claims.filter((c) => c.entity === entity).map((c) => c.attribute),
      );
      return `${entity}: ${[...known].join(", ") || "yok"}`;
    })
    .join(" | ");

function directorInput(
  question: string,
  context: ResearchContext | undefined,
  prior: (Evidence & { question: string }) | undefined,
): string {
  const lines: string[] = [];
  if (context?.messages.length) {
    lines.push(
      "Sohbet:",
      ...context.messages.map(
        (m) => `${m.role === "user" ? "Kullanıcı" : "Asistan"}: ${m.text.slice(0, 500)}`,
      ),
    );
  }
  const known = context?.known;
  if (known) {
    const described = describeConstraints({
      category: known.category ?? null,
      brands: known.brands ?? [],
      budgetMin: known.budgetMin ?? null,
      budgetMax: known.budgetMax ?? null,
      requirements: known.requirements ?? [],
    });
    if (described) lines.push(`Bilinen koşullar: ${described}`);
  }
  if (context?.running) lines.push(`Süren araştırma: "${context.running}"`);
  if (context?.shown?.length) lines.push(`Gösterilen ürünler: ${context.shown.join(" | ")}`);
  if (context) lines.push(`Sorulan soru sayısı: ${context.asked}`);
  if (prior) {
    lines.push(
      `Önceki araştırma: "${prior.question}" (ürünler: ${prior.entities.join("; ")})`,
      `Eldeki bilgiler: ${held(prior)}`,
    );
  }
  lines.push(`Son mesaj: ${question}`);
  return lines.join("\n");
}

export async function directResearch(
  input: {
    question: string;
    context?: ResearchContext;
    prior?: Evidence & { question: string };
    /** Karar 0344: ürün modeli olmayan (teknoloji/olgu) sorular da araştırılabilir. */
    topics?: boolean;
  },
  ask: (request: LlmJsonRequest) => Promise<Record<string, unknown>>,
): Promise<Directive> {
  const { question, context, prior } = input;
  const raw = await ask({
    systemInstruction: input.topics ? DIRECTOR_SYSTEM + TOPIC_SYSTEM : DIRECTOR_SYSTEM,
    input: directorInput(question, context, prior),
    schema: input.topics ? TOPIC_SCHEMA : DIRECTOR_SCHEMA,
    maxOutputTokens: 2000,
  });
  const reuse = raw.reuse === true && (prior?.claims.length ?? 0) > 0;
  const topic = input.topics && !reuse ? text(raw.topic, 60) : "";
  const discover = !reuse && topic === "" && raw.discover === true;
  // Ürün adları sohbette ya da önceki araştırmada geçenlere bağlanır.
  const said = [
    question,
    ...(context?.messages.map((m) => m.text) ?? []),
    ...(prior?.entities ?? []),
  ].join(" ");
  const models = reuse
    ? (prior?.entities ?? [])
    : discover
      ? []
      : groundEntities(strings(raw.entities, 4), said);
  // Adı geçen model varsa o esastır; konu yalnız model yokken araştırmanın öznesidir.
  const onTopic = topic !== "" && models.length === 0;
  const entities = onTopic ? [topic] : models;
  const proposed = (Array.isArray(raw.aliases) ? raw.aliases : []) as Record<string, unknown>[];
  const aliases = Object.fromEntries(
    entities.map((entity) => [
      entity,
      onTopic
        ? strings(raw.topicNames, 4)
        : proposed
            .flatMap((a) => strings(a?.names, 4))
            .filter((name) => sameIdentity(entity, name))
            .slice(0, 4),
    ]),
  );
  const standalone = text(raw.question, 400) || question;
  const plan: ResearchPlan = {
    goal: text(raw.goal, 300),
    criteria: strings(raw.criteria, 5),
    entities,
    queries: safeQueries(strings(raw.queries, 5)),
    intro: text(raw.intro, 160),
    aliases,
  };
  const asked = context?.asked ?? 0;
  const depth = raw.depth === "light" || raw.depth === "none" ? raw.depth : "full";
  // Düz aramada ve soru hakkı bitince sorulmaz.
  const clarify = depth === "none" || asked >= 2 || context?.skipped ? "" : text(raw.clarify, 160);
  const newTopic = raw.newTopic === true;
  return {
    action: clarify ? "clarify" : depth === "none" ? "search" : "research",
    clarify,
    options: clarify ? [...new Set(strings(raw.options, 6).map((o) => o.slice(0, 60)))] : [],
    depth: depth === "none" ? "full" : depth,
    question: standalone,
    reply: text(raw.reply, 240),
    reuse,
    discover,
    reason: text(raw.reason, 160),
    constraints: mergeConstraints(
      {
        category: text(raw.category, 80) || null,
        brands: strings(raw.brands, 4),
        budgetMin: amount(raw.budgetMin),
        budgetMax: amount(raw.budgetMax),
        requirements: strings(raw.requirements, 6),
      },
      context?.known,
      context?.previous,
      newTopic,
    ),
    plan,
  };
}

/**
 * Karar 0348: sohbetin karar çağrısı araştırma planını da taşıyorsa ayrı plan çağrısı yapılmaz.
 * `null`: plan eksik; motor bugünkü yönlendiriciyle planlar.
 */
export function directiveFromMove(input: {
  question: string;
  depth: "light" | "full";
  focus: ResearchFocus;
  reference: string;
  models: readonly string[];
  criteria: readonly string[];
  queries: readonly string[];
  constraints: ResearchConstraints;
}): Directive | null {
  const queries = safeQueries(input.queries);
  if (queries.length === 0 || input.criteria.length === 0) return null;
  const similar = input.focus === "alternatives";
  if (similar && !input.reference) return null;
  const entities = similar ? [] : input.models.slice(0, 4);
  if (input.focus === "compare" && entities.length < 2) return null;
  // Örnek ürünün markası, benzerlerinde aranan bir koşul değildir.
  const reference = input.reference.toLocaleLowerCase("tr-TR");
  const brands = similar
    ? input.constraints.brands.filter((b) => !reference.includes(b.toLocaleLowerCase("tr-TR")))
    : input.constraints.brands;
  return {
    action: "research",
    clarify: "",
    options: [],
    depth: input.depth,
    question: input.question,
    reply: "",
    reuse: false,
    discover: entities.length === 0,
    constraints: { ...input.constraints, brands },
    plan: {
      goal: "",
      criteria: [...input.criteria],
      entities,
      queries,
      intro: "",
      aliases: Object.fromEntries(entities.map((e) => [e, []])),
    },
  };
}
