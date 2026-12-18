import type {BankTransaction} from '@wisp/contracts';

export function datedPage(rows: BankTransaction[], params: URLSearchParams) {
  const to = params.get('filter[date][to]');
  const from = params.get('filter[date][from]');
  const inRange = rows.filter(
    (row) => row.date !== null && (!to || row.date <= to) && (!from || row.date >= from),
  );
  const sorted = [...inRange].sort((a, b) => (from ? 1 : -1) * a.date!.localeCompare(b.date!));
  const size = Number(params.get('pagination[pageSize]'));
  const index = Number(params.get('pagination[pageIndex]'));
  return {transactions: sorted.slice(index * size, (index + 1) * size), total: inRange.length};
}
