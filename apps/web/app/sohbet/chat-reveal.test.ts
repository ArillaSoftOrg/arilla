import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AfterReveal, ChatMarkdown, RevealTurn } from "./chat-markdown.tsx";
import { ChatQuestionDock } from "./chat-question-dock.tsx";
import {
  CHUNK_MS,
  FADE_MS,
  isRevealTurn,
  markRevealTurn,
  revealElapsed,
  revealRemaining,
  WORDS_PER_SECOND,
} from "./chat-reveal.ts";

const words = (count: number) => Array.from({ length: count }, (_, i) => `k${i}`).join(" ");

describe("asistan metninin okuma hızı", () => {
  it("işaretsiz tur (geçmiş sohbet) animasyonsuzdur", () => {
    expect(isRevealTurn("yok:1")).toBe(false);
    expect(revealElapsed("yok:1", "merhaba", 0)).toBeNull();
  });

  it("hedef hız saniyede 15–20 kelimedir", () => {
    expect(WORDS_PER_SECOND).toBeGreaterThanOrEqual(15);
    expect(WORDS_PER_SECOND).toBeLessThanOrEqual(20);
  });

  it("yeniden çizimde kaldığı yerden sürer, bitince tekrar oynamaz", () => {
    markRevealTurn("a:2");
    const text = words(30);
    expect(revealElapsed("a:2", text, 1000)).toBe(0);
    expect(revealElapsed("a:2", text, 1500)).toBe(500);
    expect(revealElapsed("a:2", text, 1000 + 10 * CHUNK_MS + FADE_MS)).toBeNull();
    markRevealTurn("a:2");
    expect(revealElapsed("a:2", text, 60_000)).toBeNull();
  });

  it("aynı yanıtın blokları art arda dizilir", () => {
    markRevealTurn("b:2");
    expect(revealElapsed("b:2", words(30), 0)).toBe(0);
    expect(revealElapsed("b:2", words(6), 100)).toBeCloseTo(100 - 10 * CHUNK_MS);
  });

  it("metin eksiksiz çizilir; gruplar artan gecikme alır", () => {
    markRevealTurn("c:2");
    const html = renderToStaticMarkup(
      createElement(
        RevealTurn,
        { turn: "c:2" },
        createElement(ChatMarkdown, {
          text: "bir iki üç **dört** beş\n\n- altı yedi\n\n| a | b |\n|---|---|\n| c | d |",
        }),
      ),
    );
    const delays = [...html.matchAll(/<span[^>]*animation-delay:(-?\d+)ms/g)].map((m) =>
      Number(m[1]),
    );
    expect(delays.length).toBeGreaterThan(3);
    expect(delays).toEqual([...delays].sort((x, y) => x - y));
    expect(html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ")).toContain("bir iki üç dört beş");
    expect(html).toMatch(/<li[^>]*animation-delay/);
    expect(html).toMatch(/<section[^>]*animation-delay/);
  });

  it("kalan süre metnin uzunluğundan hesaplanır; sonradan gelen bölüm süreyi uzatır, hızı değiştirmez", () => {
    expect(revealRemaining("yok:1", 0)).toBe(0);
    markRevealTurn("d:2");
    expect(revealRemaining("d:2", 0)).toBe(0);
    revealElapsed("d:2", words(180), 0);
    expect(revealRemaining("d:2", 0)).toBeCloseTo(180_000 / WORDS_PER_SECOND + FADE_MS);
    revealElapsed("d:2", words(18), 1000);
    expect(revealRemaining("d:2", 1000)).toBeCloseTo(198_000 / WORDS_PER_SECOND + FADE_MS - 1000);
    expect(revealRemaining("d:2", 60_000)).toBe(0);
  });

  it("ürün kartları metnin gösterimi bitmeden çizilmez; geçmiş sohbette hemen çizilir", () => {
    const render = (turn: string | null) =>
      renderToStaticMarkup(
        createElement(
          RevealTurn,
          { turn },
          createElement(ChatMarkdown, { text: words(40) }),
          createElement(AfterReveal, null, createElement("article", null, "kart")),
        ),
      );
    markRevealTurn("e:2");
    expect(render("e:2")).not.toContain("<article>");
    expect(render(null)).toContain("<article>kart</article>");
  });

  it("soru paneli: başlık metinden sonra yazılır, seçenekler onu bekler", () => {
    markRevealTurn("f:2");
    const panel = (turn: string | null) =>
      renderToStaticMarkup(
        createElement(
          RevealTurn,
          { turn },
          createElement(ChatMarkdown, { text: words(40) }),
          createElement(ChatQuestionDock, {
            question: {
              id: "q",
              title: "Ne için kullanacaksın?",
              options: [{ label: "Günlük", value: "a" }],
              allowCustomAnswer: true,
              skippable: true,
            },
            heading: createElement(ChatMarkdown, { text: "Ne için kullanacaksın?" }),
            open: true,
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
        ),
      );
    expect(panel("f:2")).not.toContain("Günlük");
    expect(panel(null)).toContain("Günlük");
  });

  it("işaretsiz turda ek öğe üretilmez", () => {
    const html = renderToStaticMarkup(createElement(ChatMarkdown, { text: "bir iki üç" }));
    expect(html).not.toContain("animation-delay");
  });
});
