import {type BankImportPreviewRow, searchedDay} from '@wisp/contracts';
import {format, parseISO} from 'date-fns';

export type SearchableRow = Pick<BankImportPreviewRow, 'date' | 'name' | 'amount' | 'account'>;

const AMOUNT = /^[+\-\u2212]?\p{Sc}?\s*(\d[\d.,]*)\s*\p{Sc}?$/u;
const DECIMALS = /[.,](\d{0,2})$/;

function typedAmount(query: string) {
  const digits = AMOUNT.exec(query)?.[1];
  if (!digits) return null;
  const decimals = DECIMALS.exec(digits);
  const whole = (decimals ? digits.slice(0, decimals.index) : digits).replace(/[.,]/g, '');
  return decimals ? `${whole}.${decimals[1]}` : whole;
}

export function searchableRows(rows: readonly SearchableRow[], accountNames: readonly string[]) {
  const days = new Map<string, string>();
  const shownDay = (date: string) => {
    const known = days.get(date) ?? format(parseISO(date), 'd MMM yyyy');
    days.set(date, known);
    return known;
  };
  return rows.map(({date, name, amount, account}) => ({
    date,
    amount: Math.abs(Number(amount)).toFixed(2),
    text: [name, date && shownDay(date), accountNames.length > 1 && accountNames[account]]
      .filter(Boolean)
      .join('\n')
      .toLowerCase(),
  }));
}

export function rowSearch(search: string) {
  const query = search.trim().toLowerCase();
  const amount = typedAmount(query);
  const day = searchedDay(query);
  const isOnDay = (date: string) => {
    const [year, month, dayOfMonth] = date.split('-').map(Number);
    return (
      day?.day === dayOfMonth && day.month === month && (day.year === null || day.year === year)
    );
  };
  return (row: ReturnType<typeof searchableRows>[number]) =>
    row.text.includes(query) ||
    (amount !== null && row.amount.startsWith(amount)) ||
    (row.date !== null && isOnDay(row.date));
}
