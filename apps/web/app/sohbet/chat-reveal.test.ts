import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChatMarkdown, RevealTurn } from "./chat-markdown.tsx";
import {
  CHUNK_MS,
  FADE_MS,
  isRevealTurn,
  markRevealTurn,
  revealElapsed,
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

  it("işaretsiz turda ek öğe üretilmez", () => {
    const html = renderToStaticMarkup(createElement(ChatMarkdown, { text: "bir iki üç" }));
    expect(html).not.toContain("animation-delay");
  });
});
