import type { ClarifyQuestion } from "@arilla/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { dedupeFollowUps, panelHeading, toggleSelection } from "./chat-mobile.ts";
import { ChatQuestionDock } from "./chat-question-dock.tsx";
import { PREVIEW_VISIBLE_COUNT_MOBILE, planPreview } from "./chat-result-preview.ts";
import { keyboardInsetPx } from "./chat-scroll.ts";

const question: ClarifyQuestion = {
  id: "q",
  title: "Bütçen ne kadar?",
  options: [
    { label: "Düşük", value: "a" },
    { label: "Yüksek", value: "b" },
    { label: "Fark etmez", value: "any", any: true },
  ],
  allowCustomAnswer: true,
  skippable: true,
};

describe("panelHeading: the question is never shown twice (decision 0300)", () => {
  it("hides the chat copy when the message is only the question", () => {
    expect(panelHeading("Bütçen ne kadar?", question.title, "Seç")).toEqual({
      heading: question.title,
      hideMessage: true,
    });
  });
  it("keeps the message and uses a generic heading when it already asks", () => {
    for (const content of ["Harika. Bütçen ne kadar?", "Kaça kadar bakalım?"]) {
      expect(panelHeading(content, question.title, "Seç")).toEqual({
        heading: "Seç",
        hideMessage: false,
      });
    }
  });
  it("keeps an introductory sentence next to the titled panel", () => {
    expect(panelHeading("Sana yardımcı olayım.", question.title, "Seç")).toEqual({
      heading: question.title,
      hideMessage: false,
    });
  });
});

describe("toggleSelection", () => {
  it("keeps 'Fark etmez' exclusive", () => {
    expect(toggleSelection(question, ["a"], "any")).toEqual(["any"]);
    expect(toggleSelection(question, ["any"], "a")).toEqual(["a"]);
    expect(toggleSelection(question, ["a", "b"], "a")).toEqual(["b"]);
  });
});

describe("dedupeFollowUps", () => {
  it("drops suggestions that do the same thing and keeps order", () => {
    const items = [
      { label: "Daha uygun", action: { kind: "sort", value: "price" } },
      { label: "Ucuzdan sırala", action: { kind: "sort", value: "price" } },
      { label: "Karşılaştır", action: { kind: "compare" } },
    ];
    expect(dedupeFollowUps(items).map((i) => i.label)).toEqual(["Daha uygun", "Karşılaştır"]);
  });
});

describe("keyboard and preview", () => {
  it("does not treat pinch zoom as a keyboard", () => {
    expect(keyboardInsetPx(800, { height: 400, offsetTop: 100, scale: 2 })).toBe(0);
    expect(keyboardInsetPx(800, { height: 480, offsetTop: 0, scale: 1 })).toBe(320);
  });
  it("shows six cards fully on phones", () => {
    const boxes = Array.from({ length: 12 }, (_, i) => ({
      top: Math.floor(i / 2) * 200,
      bottom: Math.floor(i / 2) * 200 + 190,
    }));
    const plan = planPreview(boxes, { visible: PREVIEW_VISIBLE_COUNT_MOBILE });
    expect(plan.interactive.filter(Boolean)).toHaveLength(6);
  });
});

describe("ChatQuestionDock", () => {
  const render = (open: boolean, extra: Partial<ClarifyQuestion> = {}) =>
    renderToStaticMarkup(
      createElement(ChatQuestionDock, {
        question: { ...question, ...extra },
        heading: question.title,
        open,
        selected: [],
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

  it("numbers the options and offers free answer, skip and collapse", () => {
    const html = render(true);
    expect(html).toContain(">1<");
    expect(html).toContain(">3<");
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain("Başka bir şey…");
    expect(html).toContain(">Atla<");
    expect(html).not.toContain("<input");
  });

  it("keeps skip and reopen reachable when minimised", () => {
    const html = render(false);
    expect(html).toContain("hidden");
    expect(html).toContain("Seçenekleri göster");
    expect(html).toContain(">Atla<");
    expect(html).toContain("Başka bir şey…");
  });

  it("uses checkboxes for multi choice", () => {
    expect(render(true, { mode: "multi" })).toContain('role="checkbox"');
  });
});

describe("dedupeFollowUps by purpose", () => {
  it("collapses a price cap and a cheapest sort into one suggestion", () => {
    const items = [
      { label: "54.000 TL altını göster", action: { kind: "set_price", maxKurus: 1 } },
      { label: "Daha uygun fiyatlıları göster", action: { kind: "set_sort", sort: "cheapest" } },
      { label: "Rengi kaldır", action: { kind: "remove_filter", field: "colors" } },
      { label: "Markayı kaldır", action: { kind: "remove_filter", field: "brand" } },
    ];
    expect(dedupeFollowUps(items).map((i) => i.label)).toEqual([
      "54.000 TL altını göster",
      "Rengi kaldır",
      "Markayı kaldır",
    ]);
  });
});
