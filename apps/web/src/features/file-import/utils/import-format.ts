import type {BankImportSummary} from '@wisp/contracts';
import {
  differenceInCalendarMonths,
  format,
  isThisYear,
  isToday,
  isYesterday,
  parseISO,
} from 'date-fns';

import {formatCurrency} from '@/utils/format-currency';

const countFormat = new Intl.NumberFormat();

export function formatCount(value: number) {
  return countFormat.format(value);
}

export function plural(count: number, one: string, many = `${one}s`) {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}

export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${formatCount(bytes)} bytes`;
  if (bytes < 1024 * 1024) return `${formatCount(Math.round(bytes / 1024))} KB`;
  return `${new Intl.NumberFormat(undefined, {maximumFractionDigits: 1}).format(bytes / 1024 / 1024)} MB`;
}

export const readingWords = (files: readonly File[]) =>
  files.length === 1 ? 'Reading your file' : 'Reading your files';

export function fileNameTail(name: string) {
  const tailLength = Math.min(12, Math.floor(name.length / 2));
  return {
    head: name.slice(0, name.length - tailLength),
    tail: name.slice(name.length - tailLength),
  };
}

export function formatShortDate(value: string) {
  const date = parseISO(value);
  return format(date, isThisYear(date) ? 'd MMM' : 'd MMM yyyy');
}

export function formatImportedDay(value: string) {
  const date = parseISO(value);
  if (isToday(date)) return 'Today';
  if (isYesterday(date)) return 'Yesterday';
  return formatShortDate(value);
}

export function formatDateRange(from: string | null, to: string | null) {
  if (!from || !to) return null;
  const start = parseISO(from);
  const end = parseISO(to);
  if (from === to) return format(end, 'd MMM yyyy');
  const sameYear = start.getFullYear() === end.getFullYear();
  return `${format(start, sameYear ? 'd MMM' : 'd MMM yyyy')} – ${format(end, 'd MMM yyyy')}`;
}

export function nameEndsWithCurrency(name: string, currency: string) {
  const code = currency.trim();
  if (!code) return false;
  const tail = name.trimEnd().slice(-code.length - 1);
  return (
    tail.slice(-code.length).toUpperCase() === code.toUpperCase() &&
    (tail.length === code.length || !/[\p{L}\p{M}\p{N}]/u.test(tail[0]))
  );
}

export const STATEMENT_GAPS_COPY = {
  title: 'No statement for some days',
  description:
    "Your statements don't cover these days, so their transactions aren't in Wisp. The balances before and after show what they add up to.",
  action: 'Import a statement',
};

export function missingAmount(amount: string, currency: string) {
  return `${formatCurrency(Number(amount), currency)} not in Wisp`;
}

export const IMPORTED_ROWS_TITLE = 'Imported transactions';

export const fileRowsTitle = (files: readonly File[]) =>
  `Transactions in ${files.length === 1 ? 'this file' : 'these files'}`;

export const doneWords = (originName: string) =>
  originName === 'Home' ? 'Go to Home' : `Back to ${originName}`;

export function summaryTitle({filesCount}: Pick<BankImportSummary, 'filesCount'>) {
  return filesCount === 1 ? 'Statement imported' : 'Statements imported';
}

const monthsIn = (from: string, to: string) =>
  differenceInCalendarMonths(parseISO(to), parseISO(from)) + 1;

export function summaryLine(
  summary: Pick<
    BankImportSummary,
    'rowsAdded' | 'rowsAlreadyPresent' | 'rowsDoubtful' | 'dateFrom' | 'dateTo'
  >,
) {
  const {rowsAdded, rowsAlreadyPresent, rowsDoubtful, dateFrom, dateTo} = summary;
  if (rowsAdded > 0) {
    const months = dateFrom && dateTo ? monthsIn(dateFrom, dateTo) : 1;
    const added = plural(rowsAdded, 'transaction');
    return months > 1 ? `${added} from ${formatCount(months)} months` : added;
  }
  if (rowsDoubtful > 0) return 'Nothing new until you answer';
  return rowsAlreadyPresent > 0
    ? `Nothing new, ${plural(rowsAlreadyPresent, 'transaction')} already in Wisp`
    : 'Nothing new';
}

export function importHeadline(summary: Pick<BankImportSummary, 'filesCount' | 'rowsAdded'>) {
  const files = plural(summary.filesCount, 'file');
  const added = summary.rowsAdded === 0 ? 'nothing new' : `${formatCount(summary.rowsAdded)} new`;
  return `${files} · ${added}`;
}

export function possibleDuplicates(count: number) {
  return plural(count, 'possible duplicate');
}

export function removeDescription(
  {rowsAdded}: Pick<BankImportSummary, 'rowsAdded'>,
  {intoSyncedAccount}: {intoSyncedAccount: boolean},
) {
  return [
    removedRows(rowsAdded),
    intoSyncedAccount && rowsAdded > 0 && 'Any that bank sync has picked up since then are kept.',
  ]
    .filter(Boolean)
    .join(' ');
}

const nameList = (names: readonly string[]) =>
  `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

export function stoppedReminders(reminded: readonly string[], removed: number) {
  if (reminded.length === 0) return null;
  if (removed === 1) return 'Its monthly import reminder stops too.';
  if (reminded.length === removed) return 'Their monthly import reminders stop too.';
  return reminded.length === 1
    ? `The monthly import reminder of ${reminded[0]} stops too.`
    : `The monthly import reminders of ${nameList(reminded)} stop too.`;
}

function removedRows(added: number) {
  if (added === 0) return 'It added no transactions, so none are removed.';
  if (added === 1) return 'This removes the transaction it added, and any changes you made to it.';
  return `This removes the ${plural(added, 'transaction')} it added, and any changes you made to them.`;
}
