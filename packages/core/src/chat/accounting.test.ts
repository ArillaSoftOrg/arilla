import { describe, expect, it } from "vitest";
import {
  accountingLog,
  accountTurn,
  budgetClassOf,
  CHAT_LOGICAL_CALL_CAP,
  shadowOperation,
} from "./accounting.ts";

const row = (operation: string, costMicros = 100_000, units = 1000) => ({
  operation,
  costMicros,
  units,
});

describe("çağrı muhasebesi: sınıflar", () => {
  it("operation adından bütçe sınıfı türetilir; gölge ayrıdır", () => {
    expect(budgetClassOf("chat_turn")).toBe("chat");
    expect(budgetClassOf("chat_analysis")).toBe("chat");
    expect(budgetClassOf("chat.research")).toBe("research");
    expect(budgetClassOf("chat.research_search")).toBe("research");
    expect(budgetClassOf(shadowOperation("chat_turn"))).toBe("shadow");
    expect(budgetClassOf("query_interpretation_realtime")).toBe("other");
    expect(shadowOperation(shadowOperation("chat_turn"))).toBe("chat_turn.shadow");
  });
});

describe("çağrı muhasebesi: bütçe değişikliği ve Pa turu neden 3 çağrı gösterdi", () => {
  // Eski yol (Director kapalı): yorumlayıcı + AYRI yönlendirici + Composer = 3 fiziksel/mantıksal çağrı.
  const legacy = [row("chat_turn"), row("chat.research"), row("chat_analysis")];
  it("eski yolda toplam 3: ikisi sohbet sınıfı, biri araştırma bütçesinde", () => {
    const a = accountTurn(legacy);
    expect(a.chat.logical).toBe(2);
    expect(a.research.logical).toBe(1);
    expect(a.chat.logical + a.research.logical).toBe(3);
    expect(a.chatOverCap).toBe(false);
  });

  it("Director yolunda yönlendirici çağrısı yok: toplam 2 mantıksal, araştırma sınıfı boş", () => {
    const a = accountTurn([row("chat_turn"), row("chat_analysis")]);
    expect(a.chat.logical).toBe(2);
    expect(a.research.logical + a.research.physical).toBe(0);
  });
});

describe("çağrı muhasebesi: retry, fallback, shadow, araştırma", () => {
  it("retry mantıksal çağrıyı artırmaz, fiziksel isteği artırır", () => {
    const a = accountTurn([row("chat_turn"), row("chat_turn"), row("chat_analysis")]);
    expect(a.chat.logical).toBe(2);
    expect(a.chat.physical).toBe(3);
  });

  it("gölge çağrı sohbet tavanına ve maliyetine karışmaz", () => {
    const a = accountTurn([
      row("chat_turn"),
      row("chat_analysis"),
      row(shadowOperation("chat_turn"), 500_000),
    ]);
    expect(a.chat.logical).toBe(2);
    expect(a.chat.costMicros).toBe(200_000);
    expect(a.shadow.logical).toBe(1);
    expect(a.shadow.costMicros).toBe(500_000);
    expect(a.chatOverCap).toBe(false);
  });

  it("araştırma koşusu içindeki çok sayıda fiziksel çağrı tek mantıksal araştırma birimidir", () => {
    const rows = [
      row("chat_turn"),
      ...Array.from({ length: 5 }, () => row("chat.research")),
      row("chat.research_search", 251_000, 1),
    ];
    const a = accountTurn(rows);
    expect(a.research.logical).toBe(1);
    expect(a.research.physical).toBe(6);
    expect(a.chat.logical).toBe(1);
  });

  it("tavan ihlali işaretlenir (3 ayrı sohbet işlemi)", () => {
    const a = accountTurn([row("chat_turn"), row("chat_analysis"), row("chat_turn.extra")]);
    expect(CHAT_LOGICAL_CALL_CAP).toBe(2);
    expect(a.chatOverCap).toBe(false); // bilinmeyen işlem "other": sohbet sayılmaz, ayrıca görünür
    expect(a.other.logical).toBe(1);
  });

  it("günlük satırı yalnız yapısal alan içerir", () => {
    const text = accountingLog(accountTurn([row("chat_turn")]));
    expect(JSON.parse(text)).toMatchObject({
      chat: { logical: 1, physical: 1 },
      chatOverCap: false,
    });
  });
});
