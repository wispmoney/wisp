/** How many of a group's payments stand around the open one: it, a newer one and an older one where they exist. */
const SHOWN = 3;

/**
 * The open payment with its neighbours, newest first, from the group's rows up to its day (newest first) and from its
 * day on (oldest day first). Both lists hold the open payment's day, and the API orders a day's rows newest first in
 * either list, so a stable sort by date keeps one order within a day. `below` is the fetched row under the last one
 * shown, so the bottom row can still be said against the payment before it.
 */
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
  // Past both pages among a crowded day's rows: none of the rows shown would stand next to it.
  if (at === -1) return {shown: [], below: null};
  const from = Math.max(0, Math.min(at - 1, merged.length - SHOWN));
  return {shown: merged.slice(from, from + SHOWN), below: merged[from + SHOWN] ?? null};
}

/**
 * How many payments the group holds, from the totals of its rows up to the open payment's day and from that day on.
 * Both count the day's rows, so those are taken off once. Null when a page is all that day's rows: then some of the
 * day's rows went unseen and the overlap is unknown.
 */
export function groupTotal<T extends {date: string | null}>(
  upToDay: {transactions: T[]; total: number},
  fromDay: {transactions: T[]; total: number},
  day: string,
  pageSize: number,
): number | null {
  const onDay = (rows: T[]) => rows.filter((row) => row.date === day).length;
  const sameDay = Math.max(onDay(upToDay.transactions), onDay(fromDay.transactions));
  if (sameDay === pageSize) return null;
  return upToDay.total + fromDay.total - sameDay;
}
