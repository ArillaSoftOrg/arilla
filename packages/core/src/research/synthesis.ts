/**
 * Araştırma cevabının bölüm bölüm yazılması (karar 0273, 0348): bölüm yaz → kural denetimi → hakem →
 * akış onarımı → yayımla. Cevap tek metindir; doğrulanan bölüm hazır olur olmaz sırayla yayımlanır ve
 * bir daha değişmez. Desteksiz cümle hiçbir yolla yayımlanmaz.
 */
import type { LlmJsonRequest } from "../llm/client.ts";
import type { Aliases } from "./claims.ts";
import { reconcile, validateSentence } from "./report.ts";
import type { Claim, ReportSentence, Source } from "./types.ts";
import { normalizeValue } from "./units.ts";

export type Ask = (request: LlmJsonRequest) => Promise<Record<string, unknown>>;

const str = { type: "string" } as const;
const list = (items: unknown) => ({ type: "array", items }) as const;
const object = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
});

export const PART_SYSTEM = `Türkiye'de deneyimli ve dürüst bir alışveriş danışmanısın. Arkadaşına anlatır gibi,
"sen" diliyle, doğal ve akıcı Türkçe yaz; rapor ya da sistem günlüğü dili kullanma. YALNIZ verilen
bilgilere dayan.

Tek ve bütün bir cevabın BİR PARAGRAFINI yazıyorsun. Cevabın planı, senin paragrafının görevi ve
kullanıcının şu ana kadar okuduğu metin verilir.
- Yalnız kendi görevini yaz; öteki paragrafların konusuna girme. Okunan metindeki bilgiyi tekrarlama,
  onunla çelişme. İlk paragraf değilsen selamlama, giriş ya da soruyu yineleme yok; metin kaldığı
  yerden sürüyormuş gibi başla.
- Uzunluk: verilen sözcük sayısını aşma. Kanıt azsa kısa yaz; dolgu yazma.
- Teknik değeri yazıp bırakma: kullanıcının gününde neyi değiştirdiğini açıkla.
- Karar için önemli yerleri **kalın** yap (en fazla iki üç sözcük grubu). Başlık, madde işareti,
  bağlantı ya da tablo yazma.
- "Verilen bilgiler", "veriler arasında yok", "kaynaklarda mevcut değil" gibi sistem sözü kullanma.
  Kararı etkileyen bir belirsizlik varsa kendi ağzınla tek cümleyle söyle (inference=true, ilgili
  ürünün bilgisine atıfla).

Cümle kuralları:
- Her cümle dayandığı bilgi kimliklerini claimIds'te taşır. Andığın her ürün için o ürünün bilgisine
  atıf ver; bilgisi olmayan ürünü anma.
- inference=false: kaynakta yazan olguyu aktaran cümle. Alıntıda olmayan nitelik, sayı ya da sebep ekleme.
- inference=true: olgulardan senin çıkardığın yorum, benzerlik, günlük kullanım etkisi ya da tavsiye.
  Sağduyuya dayalı sonuç çıkarabilirsin ama yeni ürün özelliği, yeni sayı ya da kaynakta olmayan
  üstünlük uydurma.
- Ürünün tam adını ilk anışta yaz; sonra model adını kullan. Yalnız marka adı yetmez. Paragrafı önceki
  cümleye muhtaç bir sözle ("Buna karşılık", "Ancak", "Bu") BAŞLATMA.
- Farklı ölçüleri birbirine karıştırma: motor gücü (W), emiş gücü (AW) ve basınç (Pa) eşdeğer
  değildir, aralarında kıyas kurma. Bu kural her kategorideki farklı birimler için geçerlidir.
- "Çelişkili" listesindeki değerleri gizleme: aralığı söyle ve bu ölçümlerle kesin üstünlük ilan etme.
- Kullanıcı görüşünü genel gerçek gibi değil "incelemeye göre", "kullanıcılar" diye aktar.
- Kaynak başlığı sorulandan daha özel bir sürümü gösteriyorsa cümlede o sürümü adıyla belirt.
- Kullanıcının koşullarını gözet. Fiyat bilgisi verilmedi: fiyat, bütçeye uyum, pahalılık ya da
  fiyat-performans, stok ve satıcı hakkında hiçbir şey yazma.
- Metne kimlik, köşeli parantez ya da "kaynak" numarası yazma.
- Değerleri verilen metrik ve Türkçe biçimiyle yaz (kg, L, dakika; ondalık virgül). Bir cümlede ikiden
  fazla ölçümü art arda sıralama. Türkçe yazım kurallarına uy.`;

/** Karar 0344: aynı yazım çağrısında, cevap ortaya çıktıktan sonra verilen ürün kararı (ek çağrı yok). */
export const SHOW_PRODUCTS_SYSTEM = `

showProducts: cevabını yazdıktan sonra, bu cevabın yanında adı geçen modellerin satılan ürün kartlarını göstermenin
kullanıcının sorusuna gerçekten yarayıp yaramadığına karar ver. Kullanıcı ürün seçiyor, satın almayı düşünüyor ya da
seçenek arıyorsa true. Yalnız bilgi öğrenmek istiyorsa (nasıl çalıştığı, neden, geçmişi, genel değerlendirme), ürün
istemediğini söylediyse ya da zaten sahip olduğu ürünü soruyorsa false.`;

const SENTENCE_SCHEMA = object({ text: str, claimIds: list(str), inference: { type: "boolean" } });
export const PART_SCHEMA = object({ sentences: list(SENTENCE_SCHEMA) });

const ASSESSED_SCHEMA = object({
  sentences: list(SENTENCE_SCHEMA),
  showProducts: { type: "boolean" },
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
- Bir bilginin eldeki kaynaklarda bulunmadığını ya da kıyaslanamadığını söyleyen, ürüne yeni bir
  özellik yakıştırmayan "(inference)" cümlesi desteklenmiştir.
- Farklı ölçüler (W, AW, Pa gibi) arasında kurulan kıyas her zaman false.
reason: reddettiysen en fazla 12 sözcük, kabul ettiysen boş.`;
export const JUDGE_SCHEMA = object({
  results: list(
    object({ index: { type: "integer" }, supported: { type: "boolean" }, reason: str }),
  ),
});

/** Yalnız eşleşmiş **kalın** kalır; başlık/madde işareti ve yarım yıldız düz metne döner. */
function tidy(value: string): string {
  const text = value.trim().replace(/^(?:#{1,6}|[-•]|\*(?!\*))\s+/u, "");
  return (text.match(/\*\*/g)?.length ?? 0) % 2 === 0 ? text : text.replaceAll("**", "");
}

const sentences = (value: unknown): ReportSentence[] =>
  (Array.isArray(value) ? value : []).flatMap((s: Record<string, unknown>) =>
    typeof s?.text === "string" && s.text.trim() !== ""
      ? [
          {
            text: tidy(s.text),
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
      return `#${index}${s.inference ? " (inference)" : ""} ${s.text.replaceAll("**", "")}\n${quotes}`;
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

const capitalize = (text: string) =>
  text.replace(/^(\**)(.)/u, (_, stars, first) => stars + first.toLocaleUpperCase("tr"));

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

/** Modele giden kanıt satırları: uzlaştırılmış ölçümler, çelişen değerler ve dengeli görüşler. */
function evidenceBrief(
  claims: readonly Claim[],
  sources: readonly Source[],
  entities: readonly string[],
): { lines: string; conflicts: string } {
  const { best, conflicts, disputed } = reconcile(claims, sources);
  const bySource = new Map(sources.map((s) => [s.id, s]));
  // Görüşler model başına dengeli: ilk okunan kaynak diğer modeli bastırmasın.
  const opinions = entities.flatMap((e) =>
    claims.filter((c) => c.kind === "opinion" && c.entity === e).slice(0, 18),
  );
  const lines = [...best, ...disputed, ...opinions]
    .map((c) => {
      const source = bySource.get(c.sourceId);
      return `${c.id} | ${c.entity} | ${c.attribute} | ${normalizeValue(c.value)} | ${source?.tier}: ${source?.title.slice(0, 70)} | "${c.quote.slice(0, 220)}"`;
    })
    .join("\n");
  return { lines, conflicts: conflicts.join("; ") || "yok" };
}

export interface NarratorInput {
  question: string;
  /** Takip sorusunda önceki soru: cevap bağlamı bilerek yazılır. */
  previousQuestion?: string;
  /** Kullanıcının koşulları (tür, marka, bütçe, gereksinim). */
  conditions?: string;
  aliases: () => Aliases;
  claims: readonly Claim[];
  sources: readonly Source[];
  /** Karar 0344: ürün gösterme kararı da istenir. */
  assessProducts?: boolean;
  ask: Ask;
  /** Yayımlanan bölüm: sırası kesindir ve metni bir daha değişmez. */
  publish: (text: string) => void;
  onPlan?: (parts: number) => void;
}

export interface PartSpec {
  /** Bu paragrafın görevi. */
  aim: string;
  /** Kanıtı verilecek ve anılabilecek ürünler. */
  entities: readonly string[];
  words: number;
}

/**
 * Tek cevabın yazarı. Bölümler paralel yazılabilir; hazır olan bölüm, kendinden öncekiler bitmeden
 * yayımlanmaz. `close` sonrasında (süre sınırı, durdurma) hiçbir şey yayımlanmaz.
 */
export function createNarrator(input: NarratorInput) {
  const outline: string[] = [];
  const ready = new Map<number, ReportSentence[]>();
  const published: ReportSentence[][] = [];
  const dropped: { sentence: ReportSentence; reason: string }[] = [];
  let next = 0;
  let closed = false;
  let failed = 0;
  let showProducts: boolean | undefined;

  const textOf = (part: readonly ReportSentence[]) => part.map((s) => s.text).join(" ");

  function settle(slot: number, part: ReportSentence[]): void {
    ready.set(slot, part);
    while (!closed && ready.has(next)) {
      const due = ready.get(next) as ReportSentence[];
      next++;
      if (due.length === 0) continue;
      published.push(due);
      input.publish(textOf(due));
    }
  }

  async function draft(slot: number, spec: PartSpec): Promise<ReportSentence[]> {
    const claims = input.claims.filter((c) => spec.entities.includes(c.entity));
    if (claims.length === 0) return [];
    const { lines, conflicts } = evidenceBrief(claims, input.sources, spec.entities);
    const read = published.map(textOf).join("\n\n");
    // Karar 0344: ürün kararı, cevabın tamamını gören son bölümle birlikte istenir (ek çağrı yok).
    const assess = input.assessProducts === true && slot === outline.length - 1;
    const raw = await input.ask({
      systemInstruction: assess ? PART_SYSTEM + SHOW_PRODUCTS_SYSTEM : PART_SYSTEM,
      input: [
        ...(input.previousQuestion ? [`Önceki soru: ${input.previousQuestion}`] : []),
        `Soru: ${input.question}`,
        ...(input.conditions ? [`Kullanıcının koşulları: ${input.conditions}`] : []),
        `Cevabın planı:\n${outline.map((aim, i) => `${i + 1}. ${aim}`).join("\n")}`,
        `Senin paragrafın: ${slot + 1}. ${spec.aim}`,
        `En fazla ${spec.words} sözcük.`,
        `Kullanıcının okuduğu metin: ${read || "yok (cevabın ilk paragrafı)"}`,
        `Çelişkili: ${conflicts}`,
        `Bilgiler:\n${lines}`,
      ].join("\n"),
      schema: assess ? ASSESSED_SCHEMA : PART_SCHEMA,
      maxOutputTokens: 2500,
    });
    if (assess && typeof raw.showProducts === "boolean") showProducts = raw.showProducts;
    const written = sentences(raw.sentences).slice(0, 7);
    const byId = new Map(claims.map((c) => [c.id, c]));
    const known = [...new Set(input.claims.map((c) => c.entity))];
    const candidates = written.filter((sentence) => {
      const problem = validateSentence(sentence, byId, known, input.aliases());
      if (problem) dropped.push({ sentence, reason: problem });
      return problem === null;
    });
    if (candidates.length === 0) return [];
    const supported = await judgeSentences(candidates, byId, input.ask);
    for (const sentence of candidates) {
      if (!supported.has(sentence)) {
        dropped.push({ sentence, reason: supported.reasons?.get(sentence) ?? "not_supported" });
      }
    }
    return repairFlow(written, supported);
  }

  return {
    /** Planı bildirir; dönen işlev o bölümü yazar. Yazılamayan bölüm sırayı tıkamaz. */
    plan(aims: readonly string[]): ((spec: Omit<PartSpec, "aim">) => Promise<void>)[] {
      const from = outline.length;
      outline.push(...aims);
      input.onPlan?.(aims.length);
      return aims.map((aim, i) => async (spec) => {
        const slot = from + i;
        try {
          settle(slot, await draft(slot, { ...spec, aim }));
        } catch (error) {
          if ((error as Error).message === "cancelled") throw error;
          failed++;
          settle(slot, []);
        }
      });
    },
    /** Modelsiz, sunucunun bildiği cümle (kapsam boşluğu). */
    say(text: string): void {
      if (!closed && text) input.publish(text);
    },
    close(): void {
      closed = true;
    },
    published: published as readonly (readonly ReportSentence[])[],
    dropped: dropped as readonly { sentence: ReportSentence; reason: string }[],
    failed: () => failed,
    /** Karar 0344; son bölüm yazılamadıysa bilinmez. */
    showProducts: () => showProducts,
  };
}
