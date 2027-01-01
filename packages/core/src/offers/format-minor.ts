/** "22,11 USD" - kaynak para birimiyle, float yok. */
export function formatMinorWithCurrency(minor: number, currency: string): string {
  const whole = Math.trunc(minor / 100).toLocaleString("tr-TR");
  const rest = String(Math.abs(minor % 100)).padStart(2, "0");
  return `${whole},${rest} ${currency}`;
}
