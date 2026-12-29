/**
 * Rıza geri çekilince birinci taraf ölçüm çerezleri tarayıcıda silinir. GTM/GA4 ve reklam
 * etiketleri çerezi üst alan adına yazar; sunucu yalnızca host çerezini silebildiği için
 * hem host'a hem üst alan adına göre sona erdirilir.
 */
export function expireCookies(matches: (name: string) => boolean): void {
  const host = window.location.hostname;
  const apex = host.split(".").slice(-2).join(".");
  for (const pair of document.cookie.split(";")) {
    const name = pair.split("=")[0]?.trim() ?? "";
    if (!name || !matches(name)) continue;
    for (const domain of ["", `; domain=${host}`, `; domain=.${apex}`]) {
      // biome-ignore lint/suspicious/noDocumentCookie: Cookie Store API her tarayıcıda yok.
      document.cookie = `${name}=; Max-Age=0; path=/${domain}`;
    }
  }
}
