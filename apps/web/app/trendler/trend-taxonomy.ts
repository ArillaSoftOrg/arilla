/**
 * Eski bolum capalari (karar 0316 oncesi ve 0316 donemi `/trendler#trend-<anahtar>`): yeni sekmeye ya
 * da tema bolumune yonlenir. Sekme anahtarlari artik terim slug'idir (karar 0317); bu tablo yalniz
 * ESKI adresleri yeni slug'lara cevirir. Bilinmeyen ya da zaten yeni olan capa icin null.
 */
export type LegacyAnchorTarget = { kind: "tab"; key: string } | { kind: "section"; id: string };

export function resolveLegacyTrendAnchor(hash: string): LegacyAnchorTarget | null {
  switch (hash.replace(/^#/, "")) {
    case "trend-moda":
      return { kind: "tab", key: "moda-aksesuar" };
    case "trend-guzellik":
    case "trend-guzellik-bakim":
      return { kind: "tab", key: "guzellik-kisisel-bakim" };
    case "trend-teknoloji":
      return { kind: "tab", key: "teknoloji-elektronik" };
    case "trend-otomobil-aksesuar":
      return { kind: "tab", key: "otomobil-motosiklet" };
    case "trend-now":
    case "trend-seasonal":
      return { kind: "section", id: "trend-tema-sezonluk" };
    case "trend-ogrenci":
      return { kind: "section", id: "trend-tema-ogrenci" };
    default:
      return null;
  }
}
