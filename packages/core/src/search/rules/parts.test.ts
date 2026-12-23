import { describe, expect, it } from "vitest";
import { BUILTIN_RULE_SNAPSHOT } from "./builtin.ts";
import { titleOutcome } from "./classify.ts";
import { planQuery } from "./plan.ts";

const outcome = (query: string, title: string) =>
  titleOutcome(title, planQuery(query, BUILTIN_RULE_SNAPSHOT), BUILTIN_RULE_SNAPSHOT);

describe("laptop ve makine parcalari", () => {
  it.each([
    ["laptop", "Classone M40 Gaming Laptop Soğutucu Notebook Standı, 2 Fan"],
    ["laptop", "Yate10 500 Adet Laptop Vidası Kutulu"],
    ["çim biçme makinesi", "Çim Biçme Makinesi Tekerleği 2 Adet"],
    ["matkap", "Matkap Kömürü Seti"],
    ["çamaşır makinesi", "Arçelik Çamaşır Makinesi Contası"],
  ])("%s: parca asagi iner (%s)", (query, title) => {
    expect(outcome(query, title)).toBe("demote");
  });

  it.each([
    ["laptop", "Lenovo Ideapad Slim 3 16 GB 512 GB SSD Dizüstü Bilgisayar"],
    ["çim biçme makinesi", "Elektrikli Çim Biçme Makinesi 1600W Tekerlekli"],
    ["vidalama makinesi", "Bosch Akülü Vidalama Makinesi 18V"],
    ["fotoğraf makinesi", "Canon EOS R50 Fotoğraf Makinesi"],
  ])("%s: ana urun kalir (%s)", (query, title) => {
    expect(outcome(query, title)).toBe("main");
  });

  it.each([
    ["laptop soğutucu", "Gaming Laptop Soğutucu"],
    ["makine tekerleği", "Çim Biçme Makinesi Tekerleği"],
  ])("%s: parca istenince kademe yok", (query, title) => {
    expect(outcome(query, title)).toBe("main");
  });
});
