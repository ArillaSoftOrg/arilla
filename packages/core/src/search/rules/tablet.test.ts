import { describe, expect, it } from "vitest";
import { BUILTIN_RULE_SNAPSHOT as S } from "./builtin.ts";
import { titleOutcome } from "./classify.ts";
import { planQuery } from "./plan.ts";

const outcome = (title: string) => titleOutcome(title, planQuery("tablet", S), S);

describe("tablet yedek parca ve aksesuar kapsami", () => {
  it.each([
    "Samsung Galaxy Tab S9 128 GB 11 inç Tablet",
    "Apple iPad 10. Nesil 64 GB Wi-Fi Tablet",
    "Lenovo Tab M11 8 GB 128 GB Tablet Klavyeli",
    "Redmi Pad SE 8 GB 256 GB Tablet Kalem Dahil",
    "10.1 inch Android Tablet 8GB RAM with Keyboard and Stylus",
  ])("gercek tablet geriletilmez: %s", (title) => {
    expect(outcome(title)).toBe("main");
  });

  it.each([
    "Wireless Bluetooth Keyboard for iPad Pro",
    "Stylus Pen for Android Tablet",
    "Tablet Standı Alüminyum",
    "LCD Screen Assembly for iPad Air 4",
    "Tablet Storage Bag 11 inch",
  ])("aksesuar ve parca geriler: %s", (title) => {
    expect(outcome(title)).toBe("demote");
  });
});
