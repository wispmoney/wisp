import type {Tag, TagMonthlyTotals} from '@wisp/contracts';

import {type BankTransactionDrillSearch, periodDrill} from '@/features/dashboard/utils/drill-links';
import {toCents} from '@/features/dashboard/utils/money';
import {formatMonth, monthDates, shiftMonth} from '@/features/dashboard/utils/month';

export type TagFlow = 'spending' | 'income';

export type TagColumn = {
  key: string;
  /** The column heading: a short month, or a year. */
  label: string;
  /** The month or year in full, for amounts' accessible names. */
  name: string;
  /** The running month or year, or a year cut short by where history starts. */
  soFar: boolean;
  from: string;
  /** Never past today, as the totals are read through today. */
  to: string;
};

export type TagCell = {key: string; cents: number; search: BankTransactionDrillSearch};

export type TagRow = {
  tag: Tag;
  cells: TagCell[];
  total: TagCell;
};

const earlier = (a: string, b: string) => (a < b ? a : b);

/**
 * The period's columns: each month from `from` through `to` (`YYYY-MM`), or each calendar year cut to them.
 * `incomplete` holds the months (`YYYY-MM`) not yet over, as the history reports them.
 */
export function tagColumns({
  from,
  to,
  byYear,
  today,
  incomplete,
}: {
  from: string;
  to: string;
  byYear: boolean;
  today: string;
  incomplete: ReadonlySet<string>;
}): TagColumn[] {
  const months: string[] = [];
  for (let month = from; month <= to; month = shiftMonth(month, 1)) months.push(month);
  if (byYear) {
    const start = `${from}-01`;
    const end = earlier(monthDates(to).to, today);
    return [...new Set(months.map((month) => month.slice(0, 4)))].map((year) => {
      const first = `${year}-01-01`;
      return {
        key: year,
        label: year,
        name: year,
        soFar:
          start > first || months.some((month) => month.startsWith(year) && incomplete.has(month)),
        from: first < start ? start : first,
        to: earlier(`${year}-12-31`, end),
      };
    });
  }
  return months.map((month) => ({
    key: month,
    label: formatMonth(month, 'MMM'),
    name: formatMonth(month),
    soFar: incomplete.has(month),
    from: `${month}-01`,
    to: earlier(monthDates(month).to, today),
  }));
}

const tagDrill = (tagId: string, from: string, to: string): BankTransactionDrillSearch => ({
  ...periodDrill(from, to),
  tagIds: [tagId],
});

/**
 * One row per tag with money in the columns in `flow`, largest total first. Tags the list no longer has, deleted
 * since, are left out.
 */
export function tagRows(
  totals: TagMonthlyTotals,
  tags: Tag[],
  columns: TagColumn[],
  flow: TagFlow,
): TagRow[] {
  const cents = new Map<string, Map<string, number>>();
  for (const {month, tags: parts} of totals.months) {
    const day = month.slice(0, 10);
    const column = columns.find((item) => item.from <= day && day <= item.to);
    if (!column) continue;
    for (const part of parts) {
      const byColumn = cents.get(part.tagId) ?? new Map<string, number>();
      byColumn.set(column.key, (byColumn.get(column.key) ?? 0) + toCents(part[flow]));
      cents.set(part.tagId, byColumn);
    }
  }
  const first = columns[0];
  const last = columns[columns.length - 1];
  return tags
    .flatMap((tag): TagRow[] => {
      const byColumn = cents.get(tag.id);
      if (!byColumn || [...byColumn.values()].every((value) => value === 0)) return [];
      const cells = columns.map((column) => ({
        key: column.key,
        cents: byColumn.get(column.key) ?? 0,
        search: tagDrill(tag.id, column.from, column.to),
      }));
      return [
        {
          tag,
          cells,
          total: {
            key: 'total',
            cents: cells.reduce((sum, cell) => sum + cell.cents, 0),
            search: tagDrill(tag.id, first.from, last.to),
          },
        },
      ];
    })
    .sort((a, b) => b.total.cents - a.total.cents || a.tag.name.localeCompare(b.tag.name));
}
