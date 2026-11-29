/**
 * Uretim olcum araclarinin (search-probe, search-benchmark) ortak salt okunur baglantisi.
 * Ayri modul: araclar tek dosyaya paketlendiginde birinin `main`'i digerine tasinmasin.
 */

/** Baglanti dizesine salt okunur oturum secenegi ekler (her baglanti, her islem). */
export function readOnlyUrl(url: string): string {
  const u = new URL(url);
  // Salt okunur + oturum ust siniri (katalog ozeti); aramanin kendi SET LOCAL siniri gecerli.
  const extra = "-c default_transaction_read_only=on -c statement_timeout=15000";
  const current = u.searchParams.get("options");
  u.searchParams.delete("options");
  // pg `+`'yi bosluga cevirmez (URLSearchParams oyle kodlar): %20 ile elle eklenir.
  const value = encodeURIComponent(current ? `${current} ${extra}` : extra);
  return `${u.toString()}${u.search ? "&" : "?"}options=${value}`;
}
