// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_STAGGER_MS, STAGGER_MS, watchEntrances } from "./chat-entrance.ts";
import { holdUntilDue, markRevealTurn } from "./chat-reveal.ts";

const animate = vi.fn();
Element.prototype.animate = animate;

const delays = () => animate.mock.calls.map((call) => (call[1] as { delay: number }).delay);

function body(count: number): HTMLElement {
  const root = document.createElement("div");
  const items = Array.from(
    { length: count },
    (_, i) => `<li><a href="/urun/${i}">u${i}</a></li>`,
  ).join("");
  root.innerHTML = `<div data-markdown=""><ul><li>metin</li></ul></div><ul>${items}</ul>`;
  return root;
}

afterEach(() => {
  animate.mockClear();
  vi.useRealTimers();
});

describe("bileşenlerin giriş geçişi", () => {
  it("kartlar 80 ms arayla belirir, metin listesi ve liste kutusu oynamaz", () => {
    markRevealTurn("e:2");
    watchEntrances(body(3), "e:2")();
    expect(delays().map(Math.round)).toEqual([0, STAGGER_MS, 2 * STAGGER_MS]);
  });

  it("ızgara kartları göstermeden geçiş başlamaz", async () => {
    markRevealTurn("h:2");
    const root = body(2);
    const list = root.lastElementChild as HTMLElement;
    list.setAttribute("data-deciding", "");
    const stop = watchEntrances(root, "h:2");
    expect(animate).not.toHaveBeenCalled();
    list.removeAttribute("data-deciding");
    await Promise.resolve();
    expect(animate).toHaveBeenCalledTimes(2);
    stop();
  });

  it("uzun listede bekleme sınırlıdır", () => {
    markRevealTurn("f:2");
    watchEntrances(body(30), "f:2")();
    expect(Math.max(...delays())).toBe(MAX_STAGGER_MS);
  });

  it("yeniden bağlanmada tekrar oynamaz; işaretsiz turda hiç oynamaz", () => {
    markRevealTurn("g:2");
    watchEntrances(body(3), "g:2")();
    animate.mockClear();
    watchEntrances(body(3), "g:2")();
    watchEntrances(body(3), "gecmis:2")();
    expect(animate).not.toHaveBeenCalled();
  });
});

describe("dar ekranda metnin büyümesi", () => {
  it("sırası gelmeyen parça yer kaplamaz, zamanı gelince açılır", () => {
    vi.useFakeTimers();
    const root = document.createElement("div");
    root.innerHTML = `<p data-at="0"><span data-at="0">bir</span><span data-at="167">iki</span></p>`;
    const [first, second] = [...root.querySelectorAll("span")] as HTMLElement[];
    const release = holdUntilDue(root, 0);
    expect(first?.style.display).toBe("");
    expect(second?.style.display).toBe("none");
    vi.advanceTimersByTime(167);
    expect(second?.style.display).toBe("");
    release();
  });
});
