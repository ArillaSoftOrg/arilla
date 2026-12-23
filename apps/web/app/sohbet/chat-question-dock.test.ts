import type { ClarifyQuestion } from "@arilla/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChatQuestionDock } from "./chat-question-dock.tsx";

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

const render = (question: ClarifyQuestion, variant: "dock" | "inline", selected: string[] = []) =>
  renderToStaticMarkup(
    createElement(ChatQuestionDock, {
      question,
      heading: question.title,
      variant,
      open: true,
      selected,
      disabled: false,
      onToggleOpen: () => {},
      onPick: () => {},
      onConfirm: () => {},
      onOther: () => {},
      onSkip: () => {},
    }),
  );

describe("ChatQuestionDock (shared dock + inline panel)", () => {
  it.each(["dock", "inline"] as const)(
    "renders the same panel content in the %s variant",
    (variant) => {
      const html = render(base, variant);
      expect(html).toContain(`data-variant="${variant}"`);
      expect(html).toContain("Hangisi sana uygun?");
      expect(html).toContain(">1<");
      expect(html).toContain(">3<");
      expect(html).toContain("Kısa açıklama");
      expect(html).toContain(">Atla<");
      expect(html).toContain("Başka bir şey");
    },
  );

  it("hides skip when the question is not skippable", () => {
    expect(render({ ...base, skippable: false }, "inline")).not.toContain(">Atla<");
  });

  it("shows the continue button only for multi choice with a selection", () => {
    const multi: ClarifyQuestion = { ...base, mode: "multi" };
    expect(render(multi, "inline")).not.toContain("Devam");
    expect(render(multi, "inline", ["a"])).toContain("Devam");
  });

  it("renders only the free-answer entry for an open question", () => {
    const html = render({ ...base, mode: "open", options: [] }, "inline");
    expect(html).not.toContain('role="checkbox"');
    expect(html).toContain("Başka bir şey");
  });
});
