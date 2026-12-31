import { describe, expect, it } from "vitest";
import { adaptConversation, BASE_BLOCKS, parseMobileClient } from "./client.ts";
import type { MobileBlock, MobileConversation } from "./contract.ts";

const conversation = (blocks: MobileBlock[]): MobileConversation => ({
  id: "c",
  title: "t",
  awaitingReply: false,
  messages: [{ id: 2, seq: 2, role: "assistant", blocks }],
});

const newBlocks: MobileBlock[] = [
  { type: "text", markdown: "Metin" },
  { type: "timeline", summary: "3 ürün", steps: [] },
  {
    type: "sources",
    sources: [{ publisher: "ornek.com", title: "", url: "https://ornek.com/a" }],
  },
];

const types = (c: MobileConversation) =>
  c.messages.flatMap((m) => (m.role === "assistant" ? m.blocks.map((b) => b.type) : []));

describe("mobile client capabilities (decision 0390)", () => {
  it("treats a missing or unreadable header as the first released app", () => {
    for (const header of [null, "", "garbage", "x;y;z"]) {
      expect([...parseMobileClient(header).blocks]).toEqual([...BASE_BLOCKS]);
    }
  });

  it("keeps research sources readable on the old app and drops the timeline", () => {
    const adapted = adaptConversation(conversation(newBlocks), parseMobileClient(null));
    expect(types(adapted)).toEqual(["text", "text"]);
    expect(JSON.stringify(adapted)).toContain("[ornek.com](https://ornek.com/a)");
  });

  it("sends new blocks unchanged to a client that declares them", () => {
    const client = parseMobileClient("ios; 1.1.0; blocks=timeline,sources");
    expect(client).toMatchObject({ platform: "ios", version: "1.1.0" });
    expect(adaptConversation(conversation(newBlocks), client)).toEqual(conversation(newBlocks));
  });

  it("never drops a base block, whatever the client claims", () => {
    const client = parseMobileClient("android; 9.9.9; blocks=");
    expect(types(adaptConversation(conversation([newBlocks[0] as MobileBlock]), client))).toEqual([
      "text",
    ]);
  });
});
