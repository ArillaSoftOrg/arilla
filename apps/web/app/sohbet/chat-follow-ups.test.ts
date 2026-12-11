import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("./actions.ts", () => ({ sendChatActionAction: async () => ({ status: "applied" }) }));

import { CHAT_COPY } from "./chat-copy.ts";
import { ChatFollowUps } from "./chat-follow-ups.tsx";
import { type ChatProductTools, ChatProductToolsContext } from "./chat-product-context.tsx";

const tools = {
  busy: false,
  prepareMessage: () => {},
  compare: () => {},
  openPanel: () => {},
} as unknown as ChatProductTools;

const render = (props: { explain: boolean; withTools?: boolean }) =>
  renderToStaticMarkup(
    createElement(
      ChatProductToolsContext.Provider,
      { value: props.withTools === false ? null : tools },
      createElement(ChatFollowUps, {
        followUps: [],
        target: null,
        compareProducts: [],
        explain: props.explain,
      }),
    ),
  );

describe("ChatFollowUps: Farkları açıkla düğmesi (karar 0283)", () => {
  it("takip önerisi olmasa da yalnız ortalanmış sade düğme çizilir; başlık ve çip listesi yok", () => {
    const html = render({ explain: true });
    expect(html).toContain(CHAT_COPY.explainChip);
    expect(html).toMatch(/<div class="[^"]*explainRow[^"]*"><button[^>]*explainButton/);
    expect(html).not.toContain(CHAT_COPY.followUpsHeading);
    expect(html).not.toContain("followUpChip");
  });

  it("kapalıyken ya da araç bağlamı yokken hiçbir şey çizilmez", () => {
    expect(render({ explain: false })).toBe("");
    expect(render({ explain: true, withTools: false })).toBe("");
  });

  it("takip önerileri varsa düğme onlardan SONRA gelir", () => {
    const html = renderToStaticMarkup(
      createElement(
        ChatProductToolsContext.Provider,
        { value: tools },
        createElement(ChatFollowUps, {
          followUps: [
            { label: "Daha ucuz", action: { kind: "message", text: "daha ucuz" } },
          ] as never,
          target: null,
          compareProducts: [],
          explain: true,
        }),
      ),
    );
    expect(html.indexOf("Daha ucuz")).toBeGreaterThan(-1);
    expect(html.indexOf(CHAT_COPY.explainChip)).toBeGreaterThan(html.indexOf("Daha ucuz"));
  });
});
