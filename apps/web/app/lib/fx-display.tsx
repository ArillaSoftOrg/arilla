/**
 * Doviz kuru aciklamasi (karar 0255, docs/copy.md `offers.*`). TL tutari kesin
 * magaza satis fiyati degildir; kaynak ve kur zamani her yerde gosterilir.
 * "Rates by Exchangerate.dev" baglantisi, canli kur kullanilan her yuzeyde gorunur.
 */
export const FX_CREDIT_URL = "https://exchangerate.dev";

export type FxDisplaySource = "tcmb" | "exchangerate_dev";

function trDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

function trDateTime(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Europe/Istanbul",
  }).format(date);
}

/** "TCMB kuru, 04.12.2026" ya da "Kur: Exchangerate.dev, 07.12.2026 05:16". */
export function fxRateNote(input: {
  source?: FxDisplaySource;
  /** YYYY-MM-DD (bulten ya da gozlem gunu). */
  date: string;
  /** Yalnizca canli kur: gozlem zamani (ISO, UTC). */
  at?: string | null;
}): string {
  if (input.source === "exchangerate_dev") {
    const when = input.at ? trDateTime(input.at) : null;
    return `Kur: Exchangerate.dev, ${when ?? trDate(input.date)}`;
  }
  return `TCMB kuru, ${trDate(input.date)}`;
}

export const FX_NOT_STORE_PRICE = "TL tutarı mağazanın kesin satış fiyatı değildir.";

/** Canli kur gosterilen sayfada gorunur atif baglantisi. */
export const FX_CREDIT_LABEL = "Rates by Exchangerate.dev";

export function FxCredit({ className }: { className?: string }) {
  return (
    <a className={className} href={FX_CREDIT_URL} rel="noopener noreferrer" target="_blank">
      {FX_CREDIT_LABEL}
    </a>
  );
}
