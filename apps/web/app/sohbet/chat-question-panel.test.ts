import type { ClarifyQuestion } from "@arilla/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChatQuestionPanel } from "./chat-question-panel.tsx";

const base: ClarifyQuestion = {
  id: "q",
  title: "Hangisi sana uygun?",
  options: [
    { label: "Birinci", value: "a", description: "Kısa açıklama" },
    { label: "İkinci", value: "b" },
    { label: "Fark etmez", value: "any", any: true },
  ],
  allowCustomAnswer: true,
  skippable: true,
};

const render = (question: ClarifyQuestion, titleRepeats = false) =>
  renderToStaticMarkup(
    createElement(ChatQuestionPanel, {
      question,
      titleRepeats,
      disabled: false,
      maxLength: 500,
      onAnswer: () => {},
      onCustom: () => {},
      onSkip: () => {},
    }),
  );

describe("ChatQuestionPanel (decision 0283)", () => {
  it("renders numbered single-choice rows with description, free answer and skip", () => {
    const html = render(base);
    expect(html).toContain("Hangisi sana uygun?");
    expect(html).toContain(">1<");
    expect(html).toContain(">3<");
    expect(html).toContain("Kısa açıklama");
    expect(html).toContain('placeholder="Başka bir cevap yaz"');
    expect(html).toContain(">Atla<");
    expect(html).not.toContain('role="checkbox"');
    expect(html).not.toContain(">Devam<");
  });

  it("renders checkbox rows and a disabled continue button in multi mode", () => {
    const html = render({ ...base, mode: "multi" });
    expect(html).toContain('role="checkbox"');
    expect(html).toContain('aria-checked="false"');
    expect(html).toContain("Birden fazla seçebilirsin.");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Devam<\/button>/);
  });

  it("shows only the free-text input for an open question", () => {
    const html = render({ ...base, options: [], mode: "open" });
    expect(html).not.toContain("<ul");
    expect(html).toContain('placeholder="Kısaca yaz"');
    expect(html).toContain(">Atla<");
  });

  it("hides the title visually when the message already repeats it", () => {
    const html = render(base, true);
    expect(html).toContain("Hangisi sana uygun?");
    expect(html).not.toMatch(/<h2 class="[^"]*title/);
  });

  it("omits skip when the question is not skippable", () => {
    expect(render({ ...base, skippable: false })).not.toContain(">Atla<");
  });
});
