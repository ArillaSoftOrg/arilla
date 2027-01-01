/**
 * Yeni açılan sohbetin tek seferlik ölçüm işareti. Sunucu yalnız YENİ oluşturulan sohbetin
 * adresine ekler; sayfa okuyup adresten siler, böylece yenileme ve geri tuşu yeniden saymaz.
 * İşaret kimlik ya da metin taşımaz.
 */
const PARAM = "yeni";

const KINDS = { m: "home_composer", g: "home_image", d: "guest_handoff" } as const;

export type ChatStartKind = (typeof KINDS)[keyof typeof KINDS];

export function withChatStart(href: string, kind: ChatStartKind): string {
  const [code] = Object.entries(KINDS).find(([, value]) => value === kind) ?? [];
  return `${href}${href.includes("?") ? "&" : "?"}${PARAM}=${code}`;
}

/**
 * Misafir aramasından devralınan, henüz modele hiç gitmemiş sohbet: hazır cevapla açılmıştır
 * (karar 0343) ve kullanıcı yalnız ilk sorgusunu yazmıştır.
 */
export function isUnstartedGuestChat(
  messages: readonly { role: string; guestSearch?: unknown }[],
): boolean {
  return (
    messages.some((m) => m.guestSearch !== undefined) &&
    messages.filter((m) => m.role === "user").length === 1
  );
}

/** İşaret yoksa `null`; varsa işaretsiz adres ve (tanınıyorsa) sohbet türü. */
export function takeChatStart(
  href: string,
): { cleaned: string; kind: ChatStartKind | null } | null {
  const url = new URL(href);
  const code = url.searchParams.get(PARAM);
  if (code === null) return null;
  url.searchParams.delete(PARAM);
  return {
    cleaned: `${url.pathname}${url.search}${url.hash}`,
    kind: Object.hasOwn(KINDS, code) ? KINDS[code as keyof typeof KINDS] : null,
  };
}
