/**
 * Cevabın yazılması ve denetlenmesi (karar 0273): sentez → kural denetimi → hakem → (reddedilen varsa
 * bir kez yeniden yazım) → akış onarımı. Yapı sabit değildir; yazar sorunun kapsamına göre kısa ya da
 * uzun yazar. Desteksiz cümle hiçbir yolla yayımlanmaz.
 */
import type { LlmJsonRequest } from "../llm/client.ts";
import type { Aliases } from "./claims.ts";
import { reconcile, validateSentence } from "./report.ts";
import type { Claim, ReportSentence, ResearchReport, Source } from "./types.ts";
import { normalizeValue } from "./units.ts";

export type Ask = (request: LlmJsonRequest) => Promise<Record<string, unknown>>;

const str = { type: "string" } as const;
const list = (items: unknown) => ({ type: "array", items }) as const;
const object = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
});

export const SYNTHESIS_SYSTEM = `Türkiye'de deneyimli ve dürüst bir alışveriş danışmanısın. Arkadaşına anlatır gibi,
"sen" diliyle, doğal ve akıcı Türkçe yaz. YALNIZ verilen bilgilere dayan.

Uzunluk ve yapı sabit değil, soruya göre karar ver:
- Dar bir soru (tek özellik, takip sorusu): kısa yaz; doğrudan cevap, nedeni, gerekiyorsa bir uyarı.
  Bölüm açma ya da tek bölüm aç.
- Karşılaştırma, seçim ya da ihtiyaca göre tavsiye: kapsamlı yaz. Doğrudan cevapla başla; kararı
  belirleyen farkları günlük kullanımda ne hissettireceğiyle anlat; ödünleşimleri ve kime hangisinin
  uyacağını söyle; net bir öneriyle ve önerinin neye göre değişeceğiyle bitir. Kısaltmak için
  kullanışlı bilgiyi atma: her bölüm farkın ne olduğunu, hangi durumda hissedileceğini ve ne zaman
  önemsiz kalacağını birkaç bağlantılı cümleyle anlatsın; tek cümlelik bölüm yazma. Eldeki inceleme
  ve kullanıcı görüşlerini de kullan.

Biçim:
- verdict: sorunun doğrudan cevabı (1-3 cümlelik açılış paragrafı).
- sections: gerektiği kadar. title kısa ve konuya özgü (hazır kalıp başlık kullanma). Her bölüm
  birbirine bağlanan cümlelerden oluşan bir PARAGRAF. Teknik değeri yazıp bırakma: o değerin
  kullanıcının gününde neyi değiştirdiğini açıkla. Tabloda görünecek sayıları art arda sayma.
- unknowns: yanıtlayamadığın noktalar; bunlar için verdict ya da sections içinde cümle yazma.

Cümle kuralları:
- Her cümle dayandığı bilgi kimliklerini claimIds'te taşır. Adını andığın her ürün için o ürünün
  bilgisine atıf ver.
- inference=false: kaynakta yazan olguyu aktaran cümle. Alıntıda olmayan nitelik, sayı ya da sebep ekleme.
- inference=true: olgulardan senin çıkardığın yorum, günlük kullanım etkisi ya da tavsiye. Sağduyuya
  dayalı sonuç çıkarabilirsin ("hazne küçük olduğu için büyük evde daha sık boşaltman gerekir") ama
  yeni ürün özelliği, yeni sayı ya da kaynakta olmayan üstünlük uydurma.
- Her cümle tek başına da anlaşılsın; ürünü adıyla an. Paragrafı önceki cümleye muhtaç bir sözle
  ("Buna karşılık", "Ancak", "Bu") BAŞLATMA.
- "Çelişkili" listesindeki değerleri gizleme: aralığı söyle, test koşulu farkı olabileceğini belirt ve
  bu ölçümlerle kesin üstünlük ilan etme. Farklı kaynakların farklı yöntemle ölçtüğü sonuçlar için de öyle.
- Kullanıcı görüşünü genel gerçek gibi değil "incelemeye göre", "kullanıcılar" diye aktar.
- Kaynak başlığı sorulandan daha özel bir sürümü gösteriyorsa cümlede o sürümü adıyla belirt.
- Kullanıcının koşullarını gözet. Fiyat bilgisi verilmedi: bir modelin bütçeye uyduğunu ya da
  aştığını ileri sürme.
- Metne kimlik, köşeli parantez ya da "kaynak" numarası yazma.
- Değerleri verilen metrik ve Türkçe biçimiyle yaz (kg, L, dakika; ondalık virgül). Bir cümlede ikiden
  fazla ölçümü art arda sıralama; ayrıntılı sayılar tabloda görünür.
Fiyat, stok ve satıcı yazma.`;

const SENTENCE_SCHEMA = object({ text: str, claimIds: list(str), inference: { type: "boolean" } });
export const SYNTHESIS_SCHEMA = object({
  verdict: list(SENTENCE_SCHEMA),
  sections: list(object({ title: str, sentences: list(SENTENCE_SCHEMA) })),
  unknowns: list(str),
});

export const JUDGE_SYSTEM = `Katı bir doğrulayıcısın, ama olguyu yorumdan ayırırsın. Cümleler sırayla tek bir
cevabın parçasıdır; her cümleyi altında verilen alıntılara göre değerlendir.
- İşaretsiz (olgu) cümlesi: içindeki her olgu alıntılardan çıkmalı. Eş anlamlı anlatım, birim çevirisi
  ve iki alıntıdaki değerlerden doğrudan çıkan kıyas ("daha hafif") desteklenmiştir. Tek tarafın
  değeriyle kurulan kıyas desteklenmez. Emin değilsen false.
- "(inference)" cümlesi yorum, tavsiye ya da günlük kullanım etkisidir. Dayandığı olgular alıntılardaysa
  ve sonuç sağduyuyla izliyorsa DESTEKLENMİŞTİR; sonucun alıntıda yazması gerekmez. Yalnız şunlarda
  false: yeni ürün özelliği ya da sayı, alıntıyla çelişme, kanıtsız mutlak üstünlük ("en iyi", "hiç sorun
  çıkarmaz") ya da çelişkili/farklı koşullarda ölçülmüş değerlerden belirsizlik söylemeden kesin hüküm.
reason: reddettiysen en fazla 12 sözcük, kabul ettiysen boş.`;
export const JUDGE_SCHEMA = object({
  results: list(
    object({ index: { type: "integer" }, supported: { type: "boolean" }, reason: str }),
  ),
});

const sentences = (value: unknown): ReportSentence[] =>
  (Array.isArray(value) ? value : []).flatMap((s: Record<string, unknown>) =>
    typeof s?.text === "string" && s.text.trim() !== ""
      ? [
          {
            text: s.text.trim(),
            claimIds: Array.isArray(s.claimIds)
              ? s.claimIds.filter((id): id is string => typeof id === "string").slice(0, 10)
              : [],
            inference: s.inference === true,
          },
        ]
      : [],
  );

/** İkinci model denetimi; yanıtta olmayan cümle desteklenmemiş sayılır. */
export async function judgeSentences(
  candidates: readonly ReportSentence[],
  claims: ReadonlyMap<string, Claim>,
  ask: Ask,
): Promise<Set<ReportSentence> & { reasons?: Map<ReportSentence, string> }> {
  const input = candidates
    .map((s, index) => {
      const quotes = s.claimIds
        .map((id) => claims.get(id))
        .map((c) => (c ? `- (${c.entity} | ${c.attribute}) ${c.quote}` : ""))
        .join("\n");
      return `#${index}${s.inference ? " (inference)" : ""} ${s.text}\n${quotes}`;
    })
    .join("\n\n");
  const out = await ask({
    systemInstruction: JUDGE_SYSTEM,
    input,
    schema: JUDGE_SCHEMA,
    maxOutputTokens: 4000,
  });
  const results = (Array.isArray(out.results) ? out.results : []) as Record<string, unknown>[];
  const ok = new Set(results.filter((r) => r?.supported === true).map((r) => r.index));
  const supported: Set<ReportSentence> & { reasons?: Map<ReportSentence, string> } = new Set(
    candidates.filter((_, i) => ok.has(i)),
  );
  supported.reasons = new Map(
    results.flatMap((r) => {
      const sentence = candidates[Number(r?.index)];
      return sentence && typeof r.reason === "string" && r.reason ? [[sentence, r.reason]] : [];
    }),
  );
  return supported;
}

const CONNECTIVE =
  /^(buna karşılık|buna karşın|öte yandan|diğer yandan|ancak|ama|fakat|ayrıca|üstelik|bunun yanında|buna ek olarak|yine de|dolayısıyla|bu nedenle|bu yüzden|bu durumda|yani)[,;]?\s+/iu;
const DEPENDENT = /^(bu|bunun|bunlar|bunların|onun|onların|o yüzden)\s/iu;

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase("tr") + text.slice(1);

/**
 * Silinen cümlenin ardından kalan cümle yarım görünmesin: bağlaç düşer; önceki cümleye bağlı
 * "bu/onun" ile başlayan cümle, dayanağı gittiyse gösterilmez.
 */
export function repairFlow(
  original: readonly ReportSentence[],
  kept: ReadonlySet<ReportSentence>,
): ReportSentence[] {
  const out: ReportSentence[] = [];
  original.forEach((sentence, i) => {
    if (!kept.has(sentence)) return;
    const previous = original[i - 1];
    const orphaned = previous === undefined || !kept.has(previous);
    if (!orphaned) {
      out.push(sentence);
      return;
    }
    const text = capitalize(sentence.text.replace(CONNECTIVE, ""));
    if (previous !== undefined && DEPENDENT.test(text)) return;
    out.push(text === sentence.text ? sentence : { ...sentence, text });
  });
  return out;
}

interface Group {
  title: string;
  sentences: ReportSentence[];
}

const groupsOf = (draft: Record<string, unknown>): Group[] => [
  { title: "", sentences: sentences(draft.verdict).slice(0, 4) },
  ...(Array.isArray(draft.sections) ? draft.sections : [])
    .slice(0, 8)
    .map((s: Record<string, unknown>) => ({
      title: typeof s?.title === "string" ? s.title.trim().slice(0, 80) : "",
      sentences: sentences(s?.sentences).slice(0, 7),
    })),
];

export interface ComposeInput {
  question: string;
  /** Takip sorusunda önceki soru: cevap bağlamı bilerek yazılır. */
  previousQuestion?: string;
  /** Kullanıcının koşulları (tür, marka, bütçe, gereksinim). */
  conditions?: string;
  criteria: readonly string[];
  entities: readonly string[];
  aliases: Aliases;
  claims: readonly Claim[];
  sources: readonly Source[];
  ask: Ask;
  /** Yeniden yazım turu için kalan süre yeterli mi. */
  canRevise: () => boolean;
}

export interface Composed {
  verdict: ResearchReport["verdict"];
  sections: ResearchReport["sections"];
  unknowns: string[];
  dropped: { sentence: ReportSentence; reason: string }[];
  kept: number;
}

export async function composeAnswer(input: ComposeInput): Promise<Composed> {
  const { claims, sources, entities, aliases, ask } = input;
  const { best, conflicts, disputed } = reconcile(claims, sources);
  const bySource = new Map(sources.map((s) => [s.id, s]));
  const byId = new Map(claims.map((c) => [c.id, c]));
  // Görüşler model başına dengeli: ilk okunan kaynak diğer modeli bastırmasın.
  const opinions = entities.flatMap((e) =>
    claims.filter((c) => c.kind === "opinion" && c.entity === e).slice(0, 18),
  );
  const evidence = [...best, ...disputed, ...opinions]
    .map(
      (c) =>
        `${c.id} | ${c.entity} | ${c.attribute} | ${normalizeValue(c.value)} | ${bySource.get(c.sourceId)?.tier}: ${bySource.get(c.sourceId)?.title.slice(0, 70)} | "${c.quote.slice(0, 220)}"`,
    )
    .join("\n");
  const brief = [
    ...(input.previousQuestion ? [`Önceki soru: ${input.previousQuestion}`] : []),
    `Soru: ${input.question}`,
    ...(input.conditions ? [`Kullanıcının koşulları: ${input.conditions}`] : []),
    `Ölçütler: ${input.criteria.join("; ")}`,
    `Çelişkili: ${conflicts.join("; ") || "yok"}`,
    `Bilgiler:\n${evidence}`,
  ].join("\n");

  const write = async (extra: string) => {
    const draft = await ask({
      systemInstruction: SYNTHESIS_SYSTEM,
      input: `${brief}${extra}`,
      schema: SYNTHESIS_SCHEMA,
      maxOutputTokens: 7000,
    });
    const groups = groupsOf(draft);
    const dropped: Composed["dropped"] = [];
    const candidates: ReportSentence[] = [];
    for (const sentence of groups.flatMap((g) => g.sentences)) {
      const problem = validateSentence(sentence, byId, entities, aliases);
      if (problem) dropped.push({ sentence, reason: problem });
      else candidates.push(sentence);
    }
    const supported = candidates.length
      ? await judgeSentences(candidates, byId, ask)
      : new Set<ReportSentence>();
    for (const sentence of candidates) {
      if (!supported.has(sentence)) {
        const why = (supported as { reasons?: Map<ReportSentence, string> }).reasons?.get(sentence);
        dropped.push({ sentence, reason: why ?? "not_supported" });
      }
    }
    const unknowns = (Array.isArray(draft.unknowns) ? draft.unknowns : [])
      .filter((u): u is string => typeof u === "string" && u.trim() !== "")
      .slice(0, 5);
    return { groups, supported, dropped, unknowns };
  };

  let result = await write("");
  if (result.dropped.length > 0 && input.canRevise()) {
    const notes = result.dropped
      .slice(0, 8)
      .map((d) => `- "${d.sentence.text}" → ${d.reason}`)
      .join("\n");
    const draft = result.groups
      .flatMap((g) => [...(g.title ? [`## ${g.title}`] : []), ...g.sentences.map((s) => s.text)])
      .join("\n");
    const revised = await write(
      `\n\nİlk taslağın:\n${draft}\n\nDenetimden geçmeyen cümleler ve nedenleri:\n${notes}\n\nCevabın TAMAMINI yeniden yaz. Bu cümleleri kanıta uyacak biçimde düzelt ya da çıkar; yorumsa inference=true yap ve ihtiyatlı ifade kullan. Geçen kısımları koru.`,
    ).catch(() => null);
    if (revised && revised.supported.size >= result.supported.size) result = revised;
  }

  const repaired = result.groups.map((g) => ({
    title: g.title,
    sentences: repairFlow(g.sentences, result.supported),
  }));
  return {
    verdict: repaired[0]?.sentences ?? [],
    sections: repaired.slice(1).filter((g) => g.sentences.length > 0),
    unknowns: result.unknowns,
    dropped: result.dropped,
    kept: repaired.reduce((n, g) => n + g.sentences.length, 0),
  };
}
