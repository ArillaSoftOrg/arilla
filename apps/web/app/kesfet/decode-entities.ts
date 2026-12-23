const NAMED: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
};

function decodeOnce(text: string): string {
  return text.replace(
    /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]{2,8}));/g,
    (m, dec, hex, name) => {
      if (name) return NAMED[name.toLowerCase()] ?? m;
      const code = dec ? Number.parseInt(dec, 10) : Number.parseInt(hex, 16);
      if (
        !Number.isInteger(code) ||
        code < 32 ||
        code > 0x10ffff ||
        (code >= 0xd800 && code <= 0xdfff)
      )
        return m;
      return String.fromCodePoint(code);
    },
  );
}

/**
 * Ürün adındaki HTML varlıklarını (`&amp;`, `&#39;`) düz metne çevirir. Yalnızca
 * sunum: sonuç React metni olarak basılır (HTML olarak değil), bu yüzden güvenlidir.
 * Çift kodlanmış kaynaklar (`&amp;#39;`) için en fazla iki geçiş yapılır.
 */
export function decodeHtmlEntities(text: string): string {
  if (!text.includes("&")) return text;
  const once = decodeOnce(text);
  return once.includes("&") ? decodeOnce(once) : once;
}
