/**
 * Gercek model kalibrasyon senaryolari (karar 0283, asama 6). Etiketler yapay zeka taslagidir
 * (insan etiketi yok). Kabul olcutleri `real-model-criteria.md` dosyasinda, sonuclardan ONCE
 * yazildi. Model sisteme soru sormaya ZORLANMAZ: belirgin sorguda "sorma" beklenir.
 *
 * Kume A: taklit setiyle ayni alanlar (farkli cumlelerle). Kume B: daha once hic kullanilmamis
 * sorgular. Bu dosya test verisidir; uretim kodu kategori adi icermez.
 */

export type StepExpect = {
  /** `ask`: sorulmali, `noask`: sorulmamali (arama), `either`: ikisi de makul. */
  ask: "ask" | "noask" | "either";
  /** Kabul edilen facet'ler (kanonik ad). Sorulursa bunlardan biri beklenir; bos = serbest. */
  facets?: readonly string[];
  /** Sorulursa YANLIS sayilacak facet'ler (zaten bilinen / cevaplanmis bilgi). */
  forbid?: readonly string[];
};

export type RealStep =
  | { t: "text"; text: string; exp: StepExpect }
  /** Bekleyen sorunun n'inci (any olmayan) secenegini sec. Soru yoksa adim atlanir. */
  | { t: "pick"; index: number; exp: StepExpect }
  /** "Fark etmez" secenegi; yoksa yazili "fark etmez". Soru yoksa atlanir. */
  | { t: "any"; exp: StepExpect }
  | { t: "skip"; exp: StepExpect }
  /** Yazili devretme: yapay zekaya birakir. */
  | { t: "delegate"; exp: StepExpect }
  /** Bekleyen soruya serbest metin cevap. Soru yoksa adim atlanir. */
  | { t: "custom"; text: string; exp: StepExpect };

export interface RealScenario {
  id: string;
  set: "A" | "B" | "C" | "D";
  profile?: "polluted";
  steps: readonly RealStep[];
}

const ask = (facets?: readonly string[], forbid?: readonly string[]): StepExpect => ({
  ask: "ask",
  ...(facets ? { facets } : {}),
  ...(forbid ? { forbid } : {}),
});
const noask: StepExpect = { ask: "noask" };
const either = (facets?: readonly string[], forbid?: readonly string[]): StepExpect => ({
  ask: "either",
  ...(facets ? { facets } : {}),
  ...(forbid ? { forbid } : {}),
});

const text = (value: string, exp: StepExpect): RealStep => ({ t: "text", text: value, exp });
const pick = (index: number, exp: StepExpect = either()): RealStep => ({
  t: "pick",
  index,
  exp,
});

export const REAL_SCENARIOS: readonly RealScenario[] = [
  // ------------------------------ Kume A ------------------------------
  {
    id: "a-computer-vague",
    set: "A",
    steps: [
      text("bilgisayar almak istiyorum", ask(["type", "use_case", "budget"])),
      pick(0, either(["use_case", "budget", "type", "feature"])),
      { t: "skip", exp: either() },
    ],
  },
  {
    id: "a-phone-polluted-budget",
    set: "A",
    profile: "polluted",
    steps: [
      text("yeni telefon bakıyorum", ask(["budget", "type", "use_case", "brand", "feature"])),
      pick(0, either()),
    ],
  },
  {
    id: "a-kitchen-need",
    set: "A",
    steps: [
      text("mutfak için bir şeyler lazım", ask(["type", "use_case"])),
      {
        t: "custom",
        text: "yemek yapmayı çok seviyorum ama yerim dar, dört kişilik bir aileyiz",
        exp: either(),
      },
    ],
  },
  {
    id: "a-shoe-vague",
    set: "A",
    steps: [
      text("ayakkabı", ask(["type", "use_case", "style", "gender"])),
      pick(0, either(["style", "use_case", "gender", "budget", "type", "size", "color"])),
    ],
  },
  {
    id: "a-shoe-specific",
    set: "A",
    steps: [text("siyah deri erkek klasik ayakkabı 42 numara", noask)],
  },
  {
    id: "a-perfume",
    set: "A",
    steps: [
      text("parfüm bakıyorum", ask(["style", "recipient", "occasion", "type", "gender", "taste"])),
      pick(0, either()),
    ],
  },
  {
    id: "a-sofa",
    set: "A",
    steps: [
      text(
        "oturma odam için koltuk arıyorum",
        ask(["type", "size", "style", "budget", "material"]),
      ),
      pick(0, either()),
    ],
  },
  {
    id: "a-gift-vague",
    set: "A",
    steps: [
      text("hediye arıyorum", ask(["recipient", "occasion"])),
      pick(0, either(["occasion", "budget", "style", "type", "recipient"], ["recipient"])),
    ],
  },
  {
    id: "a-gift-partial",
    set: "A",
    steps: [
      text(
        "annemin doğum günü için hediye düşünüyorum",
        either(["budget", "type", "style", "use_case"], ["recipient", "occasion"]),
      ),
    ],
  },
  {
    id: "a-delegate",
    set: "A",
    steps: [
      text("laptop öner", ask()),
      { t: "delegate", exp: noask },
      text("peki bir de fare alsam", either()),
    ],
  },
  {
    id: "a-skip-no-repeat",
    set: "A",
    steps: [text("tablet", ask()), { t: "skip", exp: noask }],
  },
  {
    id: "a-change-preference",
    set: "A",
    steps: [
      text("kulaklık arıyorum", ask()),
      pick(0, either()),
      text("aslında kablosuz olsun ve 2000 TL altı", either(undefined, ["budget"])),
    ],
  },
  {
    id: "a-topic-switch",
    set: "A",
    steps: [
      text("bebek arabası bakıyorum", ask()),
      pick(0, either()),
      text("bir de kendime parfüm bakıyorum", either()),
    ],
  },
  { id: "a-known-model", set: "A", steps: [text("iPhone 15 128 GB", noask)] },
  { id: "a-compare", set: "A", steps: [text("iPhone 15 mi Samsung S24 mü", noask)] },
  // ------------------------------ Kume B ------------------------------
  {
    id: "b-tent",
    set: "B",
    steps: [
      text("hafta sonu kamp için çadır arıyorum", either(["size", "type", "use_case", "budget"])),
      pick(0, either()),
    ],
  },
  {
    id: "b-long-detailed",
    set: "B",
    steps: [
      text(
        "Merhaba, iki çocuğum var, küçüğü 3 yaşında, evde yerimiz kısıtlı, taşınabilir ve kolay temizlenen bir mama sandalyesi bakıyorum, bütçem 3000 TL civarı",
        either(["feature", "type", "style", "use_case"], ["budget"]),
      ),
    ],
  },
  {
    id: "b-pet",
    set: "B",
    steps: [
      text("kedim için bir şey almam lazım", ask(["type", "use_case", "age", "feature"])),
      pick(0, either()),
    ],
  },
  {
    id: "b-running",
    set: "B",
    steps: [
      text("koşu için bir şeyler arıyorum", ask(["type", "use_case", "style"])),
      pick(0, either()),
    ],
  },
  {
    id: "b-skincare",
    set: "B",
    steps: [
      text("yüzüm için krem", ask(["skin_type", "concern", "type", "use_case", "age", "feature"])),
      pick(0, either()),
    ],
  },
  {
    id: "b-student",
    set: "B",
    steps: [
      text("üniversiteye başlıyorum, ne alsam?", ask(["type", "budget", "use_case"])),
      pick(0, either()),
    ],
  },
  {
    id: "b-tv",
    set: "B",
    steps: [text("55 inç televizyon", either(["budget", "brand", "feature"]))],
  },
  {
    id: "b-garden",
    set: "B",
    steps: [text("bahçe için bir şeyler", ask(["type", "use_case", "size"])), pick(0, either())],
  },
  { id: "b-specific-brand", set: "B", steps: [text("Dyson V15 süpürge", noask)] },
  {
    id: "b-casual-typo",
    set: "B",
    steps: [text("abi şu bluetooth kulaklık var ya hani ucuz bi tane lazım", either())],
  },
  {
    id: "b-budget-explicit",
    set: "B",
    steps: [text("20 bin TL altı oyun bilgisayarı", either(undefined, ["budget"]))],
  },
  {
    id: "b-baby-gift",
    set: "B",
    steps: [
      text(
        "yeni doğan bebek için hediye",
        either(["budget", "type", "style", "use_case"], ["recipient"]),
      ),
      pick(0, either()),
    ],
  },
  {
    id: "b-any-after-question",
    set: "B",
    steps: [text("kamp çadırı bakıyorum", either()), { t: "any", exp: noask }],
  },
  {
    id: "b-rug-pref-change",
    set: "B",
    steps: [
      text("oturma odası için halı", ask()),
      pick(1, either()),
      text("koyu renk olsun", either(undefined, ["color"])),
    ],
  },
  {
    id: "b-party-open",
    set: "B",
    steps: [
      text(
        "doğum günü partisi için bir şeyler lazım",
        ask(["recipient", "age", "type", "style", "use_case", "occasion"]),
      ),
      pick(0, either()),
    ],
  },
  {
    id: "b-watch",
    set: "B",
    steps: [text("kol saati", ask(["type", "style", "gender", "budget", "use_case"]))],
  },
  {
    id: "b-bike",
    set: "B",
    steps: [
      text(
        "bisiklet almayı düşünüyorum, şehir içinde kullanacağım",
        either(["type", "size", "budget", "feature"]),
      ),
    ],
  },

  // ------------------------------ Kume C ------------------------------
  // Duzeltmeden SONRA dogrulama icin yeni sorgular (A/B'de hic kullanilmadi). Beklentiler
  // sonuclardan once yazildi.
  {
    id: "c-office-chair",
    set: "C",
    steps: [
      text(
        "evden çalışıyorum, belim ağrıyor, sandalye lazım",
        either(["type", "feature", "budget", "use_case"]),
      ),
      pick(0, either()),
    ],
  },
  {
    id: "c-wedding-gift",
    set: "C",
    steps: [
      text(
        "arkadaşımın düğününe gideceğim, ne götürsem",
        ask(["budget", "type", "style", "recipient", "use_case"]),
      ),
      pick(0, either()),
      { t: "skip", exp: noask },
    ],
  },
  {
    id: "c-sleep-vague",
    set: "C",
    steps: [text("uyku düzenim için bir şeyler almak istiyorum", ask()), pick(0, either())],
  },
  {
    id: "c-coffee",
    set: "C",
    steps: [
      text("kahve yapmak için bir şey almak istiyorum", ask(["type", "use_case", "style"])),
      pick(0, either()),
      { t: "any", exp: noask },
    ],
  },
  {
    id: "c-backpack",
    set: "C",
    steps: [
      text("sırt çantası", ask()),
      {
        t: "custom",
        text: "okul için, içine laptop sığmalı",
        exp: either(undefined, ["use_case"]),
      },
    ],
  },
  {
    id: "c-winter-coat",
    set: "C",
    steps: [
      text(
        "kışlık mont arıyorum",
        either(["gender", "style", "use_case", "size", "budget", "type"]),
      ),
      pick(0, either()),
    ],
  },
  { id: "c-specific-tv", set: "C", steps: [text("Samsung 55 inç 4K QLED televizyon", noask)] },
  { id: "c-specific-shoe", set: "C", steps: [text("Nike Air Force 1 beyaz 42 numara", noask)] },
  { id: "c-phone-model", set: "C", steps: [text("Galaxy S24 Ultra 256 GB", noask)] },
  { id: "c-airpods", set: "C", steps: [text("airpods pro 2", noask)] },
  {
    id: "c-camera-multi-natural",
    set: "C",
    steps: [
      text("yeni bir kamera arıyorum, hangi özellikler önemli bilmiyorum", ask()),
      pick(0, either()),
    ],
  },
  {
    id: "c-delegate-first",
    set: "C",
    steps: [text("yeni telefon alacağım, sen karar ver", noask)],
  },
  {
    id: "c-pref-switch",
    set: "C",
    steps: [
      text("oyun mouse'u", ask()),
      pick(0, either()),
      text("yok vazgeçtim, klavye bakıyorum", either()),
    ],
  },
  {
    id: "c-long-vague",
    set: "C",
    steps: [
      text(
        "Geçen hafta arkadaşlarla konuştuk, herkes evine güzel şeyler almış, ben de evime bir şeyler almak istiyorum ama tam olarak ne olduğunu bilmiyorum",
        ask(),
      ),
      pick(0, either()),
    ],
  },
  {
    id: "c-long-specific",
    set: "C",
    steps: [
      text(
        "Annem için, 70 yaşında, bileği ince, ağır olmayan, kadranı büyük ve rakamları net okunan, deri kayışlı bir kol saati arıyorum",
        noask,
      ),
    ],
  },
  {
    id: "c-surprise-open",
    set: "C",
    steps: [text("doğum günü sürprizi planlıyorum", ask()), pick(0, either())],
  },
  {
    id: "c-baby-bath",
    set: "C",
    steps: [text("bebek banyosu için bir şeyler", ask()), pick(0, either())],
  },
  {
    id: "c-ring",
    set: "C",
    steps: [
      text("yüzük", ask(["gender", "material", "style", "type", "occasion"])),
      pick(0, either()),
    ],
  },
  {
    id: "c-gaming-any",
    set: "C",
    steps: [text("oyun için bir şeyler lazım", ask()), pick(0, either()), { t: "any", exp: noask }],
  },
  // Duzeltme oncesi (kume A/B) kosuda soru sorulmasi beklenip bastirilan belirsiz sorgularin
  // yeni cumle halleri: duzeltmenin isledigini (model clarify -> soru) yeni cumlelerle dener.
  {
    id: "c-kitchen-new",
    set: "C",
    steps: [text("mutfağım için yeni bir şeyler almak istiyorum", ask()), pick(0, either())],
  },
  {
    id: "c-garden-new",
    set: "C",
    steps: [text("balkonum için bir şeyler bakıyorum", ask()), pick(0, either())],
  },
  {
    id: "c-pet-new",
    set: "C",
    steps: [text("köpeğime bir şey almak istiyorum", ask()), pick(0, either())],
  },
  {
    id: "c-student-new",
    set: "C",
    steps: [text("lise son sınıf öğrencisi için bir şey lazım", ask()), pick(0, either())],
  },

  // ------------------------------ Kume D ------------------------------
  // Son kodla (duzeltmeler + "sen" hitabi) yeni sorgular; beklentiler sonuclardan once yazildi.
  { id: "d-handover-first", set: "D", steps: [text("bana bir hediye öner, sen seç", noask)] },
  {
    id: "d-kids-room",
    set: "D",
    steps: [text("çocuk odası için bir şeyler lazım", ask()), pick(0, either())],
  },
  {
    id: "d-monitor",
    set: "D",
    steps: [
      text("ofis için monitör", either(["size", "use_case", "budget", "type", "feature"])),
      pick(0, either()),
    ],
  },
  { id: "d-ipad", set: "D", steps: [text("iPad Air 5. nesil 64 GB", noask)] },
  {
    id: "d-summer-vague",
    set: "D",
    steps: [
      text("yazlık için bir şeyler lazım", ask()),
      { t: "custom", text: "plaj için, çocuklarla gideceğiz", exp: either() },
    ],
  },
  {
    id: "d-gym",
    set: "D",
    steps: [
      text("spor salonu için bir şeyler", ask()),
      pick(0, either()),
      { t: "any", exp: noask },
    ],
  },
  {
    id: "d-mothers-day",
    set: "D",
    steps: [
      text(
        "anneler günü hediyesi",
        either(["budget", "type", "style", "use_case"], ["recipient", "occasion"]),
      ),
    ],
  },
  { id: "d-cheap-laptop", set: "D", steps: [text("ucuz ve iyi bir laptop", either())] },
  { id: "d-toy", set: "D", steps: [text("pilli oyuncak araba 3 yaş için", either())] },
  {
    id: "d-book",
    set: "D",
    steps: [text("kitap", either(["type", "genre", "use_case", "style"])), pick(0, either())],
  },
  { id: "d-curtain", set: "D", steps: [text("yeni evime perde", either()), pick(0, either())] },
  {
    id: "d-specific-speaker",
    set: "D",
    steps: [text("bluetooth hoparlör, 2000 TL altı, suya dayanıklı", noask)],
  },
  {
    id: "d-uncertain-gift",
    set: "D",
    steps: [
      text(
        "ne alacağımdan emin değilim, arkadaşıma doğum günü için bir şey",
        ask(undefined, ["occasion", "recipient"]),
      ),
      pick(0, either()),
    ],
  },
  {
    id: "d-back-pain",
    set: "D",
    steps: [text("sırt ağrım için bir şey", ask()), pick(0, either())],
  },
];
