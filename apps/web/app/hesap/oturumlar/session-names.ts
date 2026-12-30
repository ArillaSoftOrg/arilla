/**
 * Aynı adı taşıyan oturumlar giriş sırasına göre numaralanır ("Chrome · Telefon (2)"): tarihleri
 * aynı dakikaya düşse de listede ve onay penceresinde ayırt edilirler (karar 0378).
 */
export function numberSameNames<T extends { name: string }>(
  rows: readonly T[],
  times: readonly { signedInAt: Date }[],
): T[] {
  return rows.map((row, index) => {
    const same = rows
      .map((other, at) => ({ at, name: other.name, time: times[at]?.signedInAt.getTime() ?? 0 }))
      .filter((other) => other.name === row.name)
      .sort((a, b) => a.time - b.time || a.at - b.at);
    if (same.length < 2) return row;
    return { ...row, name: `${row.name} (${same.findIndex((s) => s.at === index) + 1})` };
  });
}
