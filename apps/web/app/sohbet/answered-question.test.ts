import { describe, expect, it } from "vitest";
import { answeredQuestionText } from "./chat-thread.tsx";

describe("answeredQuestionText (karar 0283)", () => {
  it("genel giriş + ayrı soru başlığı: başlık geçmişte gösterilir", () => {
    expect(
      answeredQuestionText("Sana yardımcı olayım.", "Bilgisayarı en çok ne için kullanacaksın?"),
    ).toBe(true);
  });
  it("başlık mesajda zaten varsa ya da boşsa tekrarlanmaz", () => {
    expect(
      answeredQuestionText(
        "Bilgisayarı en çok ne için kullanacaksın?",
        "Bilgisayarı en çok ne için kullanacaksın?",
      ),
    ).toBe(false);
    expect(answeredQuestionText("Merhaba", undefined)).toBe(false);
  });
});
