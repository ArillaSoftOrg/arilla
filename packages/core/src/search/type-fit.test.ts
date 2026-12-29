import { describe, expect, it } from "vitest";
import type { LexiconEntry } from "./lexicon.ts";
import { buildTextSlots } from "./text-match.ts";
import {
  buildTaxonomy,
  type CategoryNode,
  semanticTypeFit,
  type TypeFit,
  typeFit,
  typeProfile,
} from "./type-fit.ts";

const NODES: CategoryNode[] = [
  { path: "moda", name: "Moda" },
  { path: "moda/kadin-giyim", name: "Kadın Giyim" },
  { path: "moda/kadin-giyim/dis-giyim", name: "Dış Giyim" },
  { path: "moda/kadin-giyim/dis-giyim/kaban", name: "Kaban & Mont" },
  { path: "moda/kadin-giyim/dis-giyim/palto", name: "Palto" },
  { path: "moda/kadin-giyim/elbise", name: "Elbise" },
  { path: "moda/saat/kordon", name: "Saat Kordonu" },
  { path: "giyim", name: "Giyim" },
  { path: "giyim/kadin-giyim", name: "Kadın Giyim" },
  { path: "hobi-eglence", name: "Hobi" },
  { path: "hobi-eglence/hobi-malzemeleri", name: "Hobi Malzemeleri" },
  { path: "hobi-eglence/hobi-malzemeleri/kumas", name: "Kumaş" },
  { path: "oyuncak", name: "Oyuncak" },
  { path: "oyuncak/bebekler", name: "Oyuncak Bebek" },
  { path: "kitap", name: "Kitap" },
  { path: "ev", name: "Ev" },
  { path: "ev/mobilya", name: "Mobilya" },
  { path: "ev/mobilya/kitaplik", name: "Kitaplık" },
  { path: "ev/mobilya/koltuk-ortusu", name: "Koltuk Örtüsü" },
  { path: "ev/mobilya/koltuk", name: "Koltuk" },
  { path: "ev/supurge", name: "Süpürge" },
  { path: "ev/supurge/robot-supurge", name: "Robot Süpürge" },
  { path: "ev/supurge/filtre", name: "Süpürge Filtresi" },
  { path: "ayakkabi", name: "Ayakkabı" },
  { path: "ayakkabi/sneaker", name: "Spor Ayakkabı" },
  { path: "elektronik", name: "Elektronik" },
  { path: "elektronik/yazici", name: "Yazıcı" },
  { path: "elektronik/kulaklik", name: "Kulaklık" },
  { path: "elektronik/pil", name: "Pil" },
];

const group = (normalized: string, ...surfaces: string[]): LexiconEntry[] =>
  surfaces.map((surface) => ({ kind: "synonym", surface, normalized, weight: 1 }) as LexiconEntry);

const LEXICON: LexiconEntry[] = [
  ...group("ceket", "ceket", "mont", "kaban", "coat", "jacket", "outerwear"),
  ...group("palto", "palto", "overcoat"),
  ...group("kumas", "kumaş", "kumaşı", "fabric"),
  ...group("elbise", "elbise", "dress"),
  ...group("bebek-oyuncak", "oyuncak bebek", "doll"),
  ...group("supurge", "süpürge", "robot süpürge", "vacuum"),
  ...group("kitaplik", "kitaplık", "bookshelf"),
  ...group("filtre", "filtre", "filtresi", "filter"),
  ...group("kordon", "kordon", "kayış", "strap"),
  ...group("yazici", "yazıcı", "printer"),
  ...group("ayakkabi", "ayakkabı", "shoes"),
  ...group("sneaker", "sneaker", "spor ayakkabı"),
  ...group("yun", "yün", "wool"),
  ...group("kulaklik", "kulaklık", "headphones"),
  ...group("pil", "pil", "battery"),
];

const taxonomy = buildTaxonomy(NODES, LEXICON);
const judge = (query: string, title: string, path: string | null): TypeFit => {
  const profile = typeProfile({ text: query }, taxonomy);
  if (!profile) throw new Error(`tur taninmadi: ${query}`);
  return typeFit(profile, title, path, taxonomy);
};

describe("typeFit", () => {
  it.each<[string, string, string, string | null, TypeFit]>([
    ["asil urun", "gri yün kaban", "Women Grey Wool Coat", "giyim/kadin-giyim", "fit"],
    ["kategorisiz asil urun", "gri yün kaban", "Women Grey Wool Coat", null, "fit"],
    ["kategorisiz hammadde", "gri yün kaban", "Tweed Wool Fabric For Coat", null, "wrong"],
    ["araya soz giren hedef", "kaban", "Wool Fabric for Women Winter Coat", null, "wrong"],
    ["edatsiz hammadde", "kaban", "Wool Fabric Dress Headphones Strap Coat DIY", null, "unsure"],
    ["malzeme adi", "kaban", "Fabric Coat Women", null, "fit"],
    ["faux fur", "kaban", "Faux Fur Coat for Women", null, "fit"],
    ["oyuncak bebek", "pamuk elbise", "Dress-up Cotton Doll", "oyuncak", "wrong"],
    ["tiresiz bebek", "pamuk elbise", "Dress Up Cotton Doll", "oyuncak/bebekler", "wrong"],
    ["kitap", "ahşap kitaplık", "Bamboo Dream Story", "kitap", "wrong"],
    ["yedek parca", "robot süpürge", "Robot Süpürge İçin Fırça", null, "wrong"],
    ["ozellik pil", "kulaklık", "Kulaklık 50 Saat Pil Ömrü", null, "fit"],
    ["baska aile, tek isaret", "kaban", "Leather Coat Man", "ev/mobilya", "unsure"],
  ])("%s", (_, query, title, path, expected) => {
    expect(judge(query, title, path)).toBe(expected);
  });

  it.each<[string, string, string | null]>([
    ["yün kumaş", "Tweed Wool Fabric For Coat", null],
    ["kaban kumaşı", "Wool Fabric For Coat", "hobi-eglence/hobi-malzemeleri"],
    ["robot süpürge filtresi", "HEPA Filter for Robot Vacuum", null],
    ["saat kayışı", "Leather Strap for Smart Watch", null],
    ["koltuk örtüsü", "Kadife Koltuk Örtüsü", "ev/mobilya"],
  ])("hammadde/aksesuar/parca istendiginde kalir: %s", (query, title, path) => {
    expect(judge(query, title, path)).toBe("fit");
  });

  it("cogul bas isim yalin turuyle denetlenir", () => {
    expect(judge("koltuklar", "Köşe Koltuk Takımı", "ev/mobilya")).toBe("fit");
  });

  it("karsiligi bilinmeyen turde yabanci baslik turu anmiyor diye elenmez", () => {
    const nodes = [...NODES, { path: "ev/mutfak/kapak", name: "Tencere Kapağı" }];
    const wider = buildTaxonomy(nodes, LEXICON);
    const profile = typeProfile({ text: "tencere kapağı" }, wider);
    if (!profile) throw new Error("tur yok");
    expect(typeFit(profile, "Glass Lid 28 cm", "kitap", wider)).toBe("unsure");
    expect(typeFit(profile, "Çocuk Öyküleri", "kitap", wider)).toBe("wrong");
  });

  it("agacta bilinmeyen kategori celiski sayilmaz", () => {
    expect(judge("kaban", "Women Wool Coat", "yeni-kok/alt")).toBe("fit");
  });

  it("sayiyla biten model adinda denetim yok", () => {
    expect(typeProfile({ text: "new kaban 530" }, taxonomy)).toBeNull();
  });

  it("cok aileye yayilan kap adi tek basina tur degildir, ikilisi agactaysa turdur", () => {
    const nodes = [..."abcdefgh"].map((r) => ({ path: `${r}/s`, name: `Kod${r} Seti` }));
    const wide = buildTaxonomy([...NODES, ...nodes], LEXICON);
    expect(typeProfile({ text: "alet çantası seti" }, wide)).toBeNull();
    expect(typeProfile({ text: "koda seti" }, wide)?.paths).toEqual(["a/s"]);
  });

  it("amac ekli niteleyici: aranan sey kumastir", () => {
    const profile = typeProfile({ text: "yün kabanlık kumaş" }, taxonomy);
    expect(profile?.head).toBe("kumas");
    expect(buildTextSlots("yün kabanlık kumaş", LEXICON)[1]).toEqual(
      expect.arrayContaining(["kabanlik", "kaban", "coat"]),
    );
  });

  it("hammadde istenince mamul urun ana sonuc sayilmaz", () => {
    expect(judge("kaban kumaşı", "Women Wool Coat", "moda/kadin-giyim/dis-giyim")).toBe("wrong");
  });

  it("kategorisi bos urun sirf bu yuzden elenmez", () => {
    expect(judge("elbise", "Yazlık Şık Model", null)).toBe("fit");
    expect(judge("elbise", "Yazlık Şık Model", "moda/kadin-giyim")).toBe("unsure");
  });

  it("anlamsal aday baska turu adlandiriyorsa kategorisiz de elenir", () => {
    const profile = typeProfile({ text: "gri yün palto" }, taxonomy);
    if (!profile) throw new Error("tur yok");
    expect(semanticTypeFit(profile, "Gri Triko Elbise", null, taxonomy)).toBe("wrong");
    expect(semanticTypeFit(profile, "Gri Wool Overcoat", null, taxonomy)).toBe("fit");
    expect(semanticTypeFit(profile, "Gri Uzun Model", null, taxonomy)).toBe("fit");
  });
});

it("alt tur adi baska tur sayilmaz", () => {
  const profile = typeProfile({ text: "koşu ayakkabısı" }, taxonomy);
  if (!profile) throw new Error("tur yok");
  expect(semanticTypeFit(profile, "Hafif antrenman sneaker modeli", null, taxonomy)).not.toBe(
    "wrong",
  );
});

describe("typeProfile", () => {
  it("taninmayan ya da turu olmayan sorguda denetim yoktur", () => {
    expect(typeProfile({ text: "iphone 15" }, taxonomy)).toBeNull();
    expect(typeProfile({ text: "" }, taxonomy)).toBeNull();
    // Bas isim yazici degil, bilinmeyen parcadir: yazici turune dusulmez.
    expect(typeProfile({ text: "yazıcı kartuşu" }, taxonomy)).toBeNull();
  });

  it("sondaki renk bas isim olmaz, edattan sonrasi tur sayilmaz", () => {
    expect(typeProfile({ text: "kaban gri" }, taxonomy)?.head).toBe("kaban");
    expect(typeProfile({ text: "fabric for coat" }, taxonomy)?.head).toBe("fabric");
  });
});
