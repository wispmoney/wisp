const SHOWN = 3;

export function nearbyPayments<T extends {id: string; date: string | null}>(
  upToDay: T[],
  fromDay: T[],
  id: string,
): {shown: T[]; below: T | null} {
  const seen = new Set<string>();
  const merged = [...upToDay, ...fromDay]
    .filter((row) => !seen.has(row.id) && seen.add(row.id))
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const at = merged.findIndex((row) => row.id === id);
  if (at === -1) return {shown: [], below: null};
  const from = Math.max(0, Math.min(at - 1, merged.length - SHOWN));
  return {shown: merged.slice(from, from + SHOWN), below: merged[from + SHOWN] ?? null};
}

export function groupTotal<T extends {date: string | null}>(
  upToDay: {transactions: T[]; total: number},
  fromDay: {transactions: T[]; total: number},
  day: string,
  pageSize: number,
): number | null {
  const onDay = (rows: T[]) => rows.filter((row) => row.date === day).length;
  const sameDay = Math.max(onDay(upToDay.transactions), onDay(fromDay.transactions));
  const dayFillsAPage = sameDay === pageSize;
  if (dayFillsAPage) return null;
  return upToDay.total + fromDay.total - sameDay;
}
