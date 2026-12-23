import { describe, expect, it } from "vitest";
import { isChatShareEnabled } from "./config.ts";
import type { ChatMessageView } from "./service.ts";
import { generateShareToken, isShareToken, sanitizeMessagesForShare } from "./share.ts";

const intent = null;

const messages: ChatMessageView[] = [
  {
    id: 1,
    seq: 1,
    role: "user",
    kind: "text",
    content: "kırmızı çanta",
    value: null,
    attachmentId: "11111111-1111-4111-8111-111111111111",
  },
  {
    id: 2,
    seq: 2,
    role: "user",
    kind: "text",
    content: "",
    value: null,
    attachmentId: "22222222-2222-4222-8222-222222222222",
  },
  {
    id: 3,
    seq: 3,
    role: "assistant",
    kind: "clarify",
    content: "Bütçen nedir?",
    question: null,
    imageSummary: {
      attachmentId: "11111111-1111-4111-8111-111111111111",
      text: "kırmızı deri çanta",
    },
  },
  {
    id: 4,
    seq: 4,
    role: "assistant",
    kind: "search",
    content: "Sonuçlar",
    intent,
    source: "model",
    helpful: true,
    explanationHelpful: false,
    imageSummary: { attachmentId: "11111111-1111-4111-8111-111111111111", text: "özet" },
  },
];

describe("sanitizeMessagesForShare", () => {
  const out = sanitizeMessagesForShare(messages);
  const json = JSON.stringify(out);

  it("gorsel eki, ozeti ve kimligi paylasima sizmaz", () => {
    expect(json).not.toContain("attachmentId");
    expect(json).not.toContain("imageSummary");
    expect(json).not.toContain("kırmızı deri çanta");
    expect(json).not.toContain("11111111-1111");
  });

  it("yalniz-gorsel (bos metinli) kullanici mesaji elenir", () => {
    expect(out.map((m) => m.seq)).toEqual([1, 3, 4]);
  });

  it("oylar atilir; metin ve niyet korunur", () => {
    const search = out.find((m) => m.seq === 4);
    expect(search).toMatchObject({ kind: "search", content: "Sonuçlar", helpful: null });
    expect(json).not.toContain("explanationHelpful");
    expect(out.find((m) => m.seq === 1)).toMatchObject({ content: "kırmızı çanta" });
  });

  it("girdiyi degistirmez", () => {
    expect(messages[0]).toHaveProperty("attachmentId");
    expect(messages[3]).toHaveProperty("imageSummary");
  });
});

describe("paylasim anahtari", () => {
  it("22 karakter base64url, her seferinde farkli", () => {
    const a = generateShareToken();
    const b = generateShareToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(a).not.toBe(b);
    expect(isShareToken(a)).toBe(true);
  });

  it("bozuk degerleri reddeder", () => {
    for (const bad of [
      "",
      "kisa",
      "a".repeat(23),
      `${"a".repeat(21)}/`,
      "../etc/passwd-----",
      " ".repeat(22),
    ]) {
      expect(isShareToken(bad)).toBe(false);
    }
  });
});

describe("isChatShareEnabled", () => {
  it("varsayilan kapali; sohbet kesfi de acik olmali", () => {
    expect(isChatShareEnabled({})).toBe(false);
    expect(isChatShareEnabled({ CHAT_SHARE_ENABLED: "true" })).toBe(false);
    expect(isChatShareEnabled({ CHAT_DISCOVERY_ENABLED: "true" })).toBe(false);
    expect(isChatShareEnabled({ CHAT_DISCOVERY_ENABLED: "true", CHAT_SHARE_ENABLED: "true" })).toBe(
      true,
    );
  });
});
