import type { ClarifyQuestion } from "@arilla/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChatQuestionDock } from "./chat-question-dock.tsx";
import { CHAT_MESSAGE_MAX } from "./chat-shell-parts.tsx";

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
      custom: null,
      onCustomChange: () => {},
      onCustomSubmit: () => {},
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

describe("ChatQuestionDock in-card custom answer (decision 0412)", () => {
  const renderCustom = (
    custom: string | null,
    extra: { question?: ClarifyQuestion; disabled?: boolean } = {},
  ) => {
    const question = extra.question ?? base;
    return renderToStaticMarkup(
      createElement(ChatQuestionDock, {
        question,
        heading: question.title,
        variant: "inline",
        open: true,
        selected: [],
        disabled: extra.disabled ?? false,
        onToggleOpen: () => {},
        onPick: () => {},
        onConfirm: () => {},
        custom,
        onCustomChange: () => {},
        onCustomSubmit: () => {},
        onSkip: () => {},
      }),
    );
  };

  it("shows only the entry button while closed", () => {
    const html = renderCustom(null);
    expect(html).toContain("Başka bir şey");
    expect(html).not.toContain("data-custom-answer");
    expect(html).not.toContain('type="text"');
  });

  it("opens an input inside the card and hides the entry button", () => {
    const html = renderCustom("ince");
    expect(html).toContain("data-custom-answer");
    expect(html).toContain('value="ince"');
    expect(html).toContain('aria-label="Kendi cevabın"');
    expect(html).toContain(`maxLength="${CHAT_MESSAGE_MAX}"`);
    expect(html).not.toContain("Başka bir şey");
    // Seçenekler ve Atla açık alanla birlikte kullanılabilir kalır.
    expect(html).toContain(">Birinci<");
    expect(html).toContain(">Atla<");
  });

  it("disables send for an empty or blank draft and while a send is running", () => {
    const sendDisabled = (html: string) =>
      /<button[^>]*aria-label="(Gönder|Gönderiliyor)"[^>]*disabled/.test(html);
    expect(sendDisabled(renderCustom(""))).toBe(true);
    expect(sendDisabled(renderCustom("   "))).toBe(true);
    expect(sendDisabled(renderCustom("merhaba"))).toBe(false);
    expect(sendDisabled(renderCustom("merhaba", { disabled: true }))).toBe(true);
    expect(renderCustom("merhaba", { disabled: true })).toMatch(/<input[^>]*disabled/);
  });

  it("follows allowCustomAnswer: hidden when false, always available for open questions", () => {
    const noCustom = { ...base, allowCustomAnswer: false };
    expect(renderCustom(null, { question: noCustom })).not.toContain("Başka bir şey");
    expect(renderCustom("x", { question: noCustom })).not.toContain("data-custom-answer");
    const open: ClarifyQuestion = { ...base, mode: "open", options: [], allowCustomAnswer: false };
    expect(renderCustom(null, { question: open })).toContain("Başka bir şey");
  });
});
