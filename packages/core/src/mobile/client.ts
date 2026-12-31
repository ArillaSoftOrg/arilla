/**
 * Mobil istemcinin bildirdiği sürüm ve blok yeteneği (karar 0390).
 *
 * Bu bilgi YETKİ DEĞİLDİR: istemci istediğini yazabilir. Yalnız aynı kullanıcının zaten göreceği
 * içeriğin SUNUMUNU uyarlar; hiçbir erişim, bayrak, kota ya da veri kararı buna bakmaz.
 */
import type { MobileBlock, MobileConversation } from "./contract.ts";

export const CLIENT_HEADER = "x-manicepte-client";

/** Başlık göndermeyen ilk yayınlanan uygulamanın (1.0.0, 645d3119) çizebildiği bloklar. */
export const BASE_BLOCKS = [
  "text",
  "question",
  "products",
  "notes",
  "comparison",
  "chips",
  "live",
  "linkSource",
  "pending",
  "failed",
] as const satisfies readonly MobileBlock["type"][];

export interface MobileClient {
  platform: "android" | "ios" | "unknown";
  version: string | null;
  blocks: ReadonlySet<string>;
}

/** `android; 1.1.0; blocks=text,sources`. Okunamayan başlık temel kümeye düşer. */
export function parseMobileClient(header: string | null | undefined): MobileClient {
  const [platform, version, blocks] = (header ?? "")
    .slice(0, 400)
    .split(";")
    .map((p) => p.trim());
  const declared = blocks?.startsWith("blocks=")
    ? blocks
        .slice("blocks=".length)
        .split(",")
        .filter((b) => /^[A-Za-z]{1,32}$/.test(b))
    : [];
  return {
    platform: platform === "android" || platform === "ios" ? platform : "unknown",
    version: version && /^\d{1,4}(\.\d{1,4}){0,3}$/.test(version) ? version : null,
    blocks: new Set<string>([...BASE_BLOCKS, ...declared]),
  };
}

/** İstemcinin çizemediği bloğun metin karşılığı; karşılığı yoksa `null` (atlanır). */
function fallbackOf(block: MobileBlock): MobileBlock | null {
  if (block.type !== "sources") return null;
  const lines = block.sources.map((s) => `- [${s.title || s.publisher}](${s.url})`);
  return { type: "text", markdown: `### Kaynaklar\n\n${lines.join("\n")}` };
}

export function adaptConversation(
  conversation: MobileConversation,
  client: MobileClient,
): MobileConversation {
  return {
    ...conversation,
    messages: conversation.messages.map((message) =>
      message.role === "user"
        ? message
        : {
            ...message,
            blocks: message.blocks.flatMap((block) => {
              if (client.blocks.has(block.type)) return [block];
              const fallback = fallbackOf(block);
              return fallback ? [fallback] : [];
            }),
          },
    ),
  };
}
