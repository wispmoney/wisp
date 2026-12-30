import {type BankImportPreviewRow, searchedAmount, searchedDay} from '@wisp/contracts';

import {realText} from '@/utils/account-numbers';

export type SearchableRow = Pick<BankImportPreviewRow, 'date' | 'name' | 'amount' | 'account'>;

type SearchedRow = {date: string | null; amount: number; text: string};

export function searchableRows<Row extends SearchableRow>(
  rows: readonly Row[],
  accountNames: readonly string[],
) {
  return rows.map((row) => ({
    row,
    date: row.date,
    amount: Math.abs(Number(row.amount)),
    text: [realText(row.name), accountNames.length > 1 && accountNames[row.account]]
      .filter(Boolean)
      .join('\n')
      .toLowerCase(),
  }));
}

export function rowSearch(search: string) {
  const query = search.trim().toLowerCase();
  const amount = searchedAmount(search);
  const day = searchedDay(query);
  const isOnDay = (date: string) => {
    if (!day) return false;
    const [year, month, dayOfMonth] = date.split('-').map(Number);
    return (
      day.day === dayOfMonth && day.month === month && (day.year === null || day.year === year)
    );
  };
  return (row: SearchedRow) =>
    row.text.includes(query) ||
    (amount !== null && row.amount === Number(amount)) ||
    (row.date !== null && isOnDay(row.date));
}
