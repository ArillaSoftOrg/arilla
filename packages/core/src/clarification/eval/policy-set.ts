/**
 * Netlestirme politikasi degerlendirme seti (plan F2, karar 0234 oncesi). TASLAK: etiketler yapay
 * zeka taslagidir. `review: "human"` vakalari kritik ya da belirsizdir ve insan dogrulamasi olmadan
 * kabul olcutune (gereksiz soru <= %10, gerekli soru kacirma <= %15) SAYILMAZ.
 *
 * Etiket anlami:
 * - `ask`: tam aramadan ONCE anlamli bir tercih sorusu sorulmali (genis/belirsiz sorgu).
 * - `search`: dogrudan aranmali (yeterince belirgin; soru surtunmeden baska bir sey katmaz).
 * `facets`: `ask` vakasinda beklenen ilk sorunun olasi konulari (biri yeterli). Siralama onemli degil.
 *
 * Kural: "goster/listele", butce ya da marka TEK BASINA netlik garantisi degildir; bu yuzden bu tur
 * sinyal iceren `ask` vakalari bilincli olarak sette vardir.
 */

export type ClarifyLabel = "ask" | "search";
export type ClarifyFacet =
  | "use_case"
  | "product_type"
  | "budget"
  | "size"
  | "recipient"
  | "style"
  | "scent_family"
  | "skin_type"
  | "compatibility"
  | "material"
  | "gender";

export interface ClarifyCase {
  id: string;
  domain: string;
  q: string;
  label: ClarifyLabel;
  facets?: readonly ClarifyFacet[];
  review: "draft" | "human";
  note?: string;
}

const c = (
  id: string,
  domain: string,
  q: string,
  label: ClarifyLabel,
  facets: readonly ClarifyFacet[] = [],
  review: ClarifyCase["review"] = "draft",
  note?: string,
): ClarifyCase => ({
  id,
  domain,
  q,
  label,
  ...(facets.length > 0 ? { facets } : {}),
  review,
  ...(note ? { note } : {}),
});

export const CLARIFY_POLICY_SET: readonly ClarifyCase[] = [
  // --- bilgisayar ---------------------------------------------------------------------
  c("pc-generic", "computer", "dizüstü bilgisayar", "ask", ["use_case", "budget"]),
  c("pc-bilgisayar", "computer", "bilgisayar", "ask", ["product_type", "use_case"]),
  c(
    "pc-budget-only",
    "computer",
    "30 bin tl altı laptop",
    "ask",
    ["use_case"],
    "human",
    "bütçe var ama kullanım amacı belirsiz; bazı kullanıcılar doğrudan liste bekler",
  ),
  c(
    "pc-show",
    "computer",
    "laptop göster",
    "ask",
    ["use_case"],
    "human",
    "'göster' aciliyet sinyali; sürtünme ağırlığı artar ama tek başına netlik değil",
  ),
  c("pc-gaming", "computer", "oyun için laptop", "search", [], "draft"),
  c("pc-gaming-budget", "computer", "40 bin tl altı oyuncu laptop rtx", "search"),
  c("pc-model", "computer", "lenovo ideapad slim 3 15iah8", "search"),
  c(
    "pc-brand-only",
    "computer",
    "asus laptop",
    "ask",
    ["use_case", "budget"],
    "human",
    "marka var; ürün ailesi çok geniş",
  ),
  c("pc-office", "computer", "ofis için hafif dizüstü 16gb ram", "search"),
  c(
    "pc-student",
    "computer",
    "öğrenci laptopu",
    "ask",
    ["budget"],
    "human",
    "kullanım amacı var; bütçe en çok bilgi kazancı sağlayan facet olabilir",
  ),

  // --- parfüm -------------------------------------------------------------------------
  c("perfume-generic", "perfume", "parfüm", "ask", ["gender", "scent_family"]),
  c(
    "perfume-budget",
    "perfume",
    "1000 tl altı parfüm",
    "ask",
    ["gender", "scent_family"],
    "human",
    "bütçe tek başına netlik sağlamaz",
  ),
  c("perfume-women", "perfume", "kadın parfümü", "ask", ["scent_family"]),
  c("perfume-specific", "perfume", "dior sauvage edp 100 ml", "search"),
  c("perfume-family", "perfume", "odunsu erkek parfümü", "search"),
  c(
    "perfume-gift",
    "perfume",
    "sevgiliye parfüm",
    "ask",
    ["gender", "scent_family"],
    "human",
    "hediye + parfüm: alıcının cinsiyeti kritik",
  ),

  // --- mobilya ------------------------------------------------------------------------
  c("furn-generic", "furniture", "mobilya", "ask", ["product_type"]),
  c("furn-sofa", "furniture", "koltuk takımı", "ask", ["size", "style"]),
  c(
    "furn-desk",
    "furniture",
    "çalışma masası",
    "ask",
    ["size"],
    "human",
    "ölçü önemli ama çoğu kullanıcı önce görmek ister",
  ),
  c("furn-specific", "furniture", "120x60 beyaz çalışma masası", "search"),
  c("furn-chair", "furniture", "ergonomik ofis sandalyesi", "search"),

  // --- hediye -------------------------------------------------------------------------
  c("gift-generic", "gift", "hediye", "ask", ["recipient", "budget"]),
  c("gift-dad", "gift", "babama hediye", "ask", ["budget", "use_case"]),
  c(
    "gift-budget",
    "gift",
    "500 tl altı hediye",
    "ask",
    ["recipient"],
    "human",
    "bütçe var, alıcı yok",
  ),
  c("gift-specific", "gift", "erkek arkadaşa deri cüzdan", "search"),
  c(
    "gift-show",
    "gift",
    "hediye önerilerini listele",
    "ask",
    ["recipient"],
    "human",
    "'listele' tek başına netlik değil; alıcısız liste çok geniş",
  ),

  // --- kask ---------------------------------------------------------------------------
  c("helmet-generic", "helmet", "kask", "ask", ["use_case"]),
  c(
    "helmet-moto",
    "helmet",
    "motosiklet kaskı",
    "ask",
    ["size", "style"],
    "human",
    "kapalı/açık tip ve beden; bazıları doğrudan liste ister",
  ),
  c("helmet-bike", "helmet", "bisiklet kaskı m beden", "search"),
  c("helmet-specific", "helmet", "ls2 ff800 storm kapalı kask", "search"),

  // --- ayakkabı -----------------------------------------------------------------------
  c("shoe-generic", "shoes", "ayakkabı", "ask", ["gender", "use_case"]),
  c("shoe-sport", "shoes", "spor ayakkabı", "ask", ["gender"]),
  c("shoe-specific", "shoes", "nike air max 90 beyaz 42", "search"),
  c("shoe-women-run", "shoes", "kadın koşu ayakkabısı", "search"),
  c(
    "shoe-brand",
    "shoes",
    "adidas ayakkabı",
    "ask",
    ["gender", "use_case"],
    "human",
    "marka var; tür ve cinsiyet belirsiz",
  ),

  // --- yedek parça / uyumluluk ---------------------------------------------------------
  c("part-generic", "parts", "yedek parça", "ask", ["compatibility", "product_type"]),
  c(
    "part-battery",
    "parts",
    "laptop bataryası",
    "ask",
    ["compatibility"],
    "human",
    "uyumlu model olmadan aramak yanlış ürün getirir (kritik)",
  ),
  c("part-specific", "parts", "hp 15-dw batarya", "search"),
  c("part-filter", "parts", "dyson v11 filtre", "search"),
  c(
    "part-charger",
    "parts",
    "şarj aleti",
    "ask",
    ["compatibility"],
    "human",
    "cihaz/konnektör belirsiz (kritik)",
  ),

  // --- kozmetik -----------------------------------------------------------------------
  c("cosm-generic", "cosmetics", "cilt bakım", "ask", ["skin_type", "product_type"]),
  c("cosm-cream", "cosmetics", "nemlendirici krem", "ask", ["skin_type"]),
  c("cosm-specific", "cosmetics", "la roche posay effaclar duo 40 ml", "search"),
  c("cosm-oily", "cosmetics", "yağlı cilt için güneş kremi spf 50", "search"),
  c(
    "cosm-shampoo",
    "cosmetics",
    "şampuan",
    "ask",
    ["use_case"],
    "human",
    "saç tipi faydalı ama sürtünme düşük değerli olabilir",
  ),

  // --- belirgin genel sorgular (soru sormamalı) ----------------------------------------
  c("spec-phone", "electronics", "iphone 15 128 gb siyah", "search"),
  c("spec-earbuds", "electronics", "airpods pro 2", "search"),
  c("spec-airfryer", "home", "philips airfryer xl", "search"),
  c("spec-termos", "home", "stanley termos 1 litre", "search"),
  c("spec-gtin", "electronics", "8806094937045", "search", [], "draft", "barkod/GTIN: kesin"),
  c("spec-vacuum", "home", "dyson v15 detect", "search"),
  c("spec-cable", "electronics", "usb c to usb c 100w kablo 2 metre", "search"),
  c("spec-tshirt", "fashion", "beyaz basic erkek tişört l beden", "search"),

  // --- geniş elektronik ----------------------------------------------------------------
  c("elec-phone", "electronics", "telefon", "ask", ["budget", "product_type"]),
  c("elec-tv", "electronics", "televizyon", "ask", ["size", "budget"]),
  c(
    "elec-headphone",
    "electronics",
    "kulaklık",
    "ask",
    ["product_type", "use_case"],
    "human",
    "kulak içi/üstü ve kablosuz ayrımı; sık aranan, sürtünme maliyeti yüksek",
  ),
  c(
    "elec-watch",
    "electronics",
    "akıllı saat",
    "ask",
    ["compatibility", "budget"],
    "human",
    "telefon uyumu (iOS/Android) kritik olabilir",
  ),
];
