import type {BankImportAccount, BankImportSummary} from '@wisp/contracts';
import {format, isThisYear, isToday, isYesterday, parseISO} from 'date-fns';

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

/** The part of a file name kept whole when the name is cut short: its end, where versions and extensions differ. */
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

/**
 * Whether an account's name already ends with its currency code as a whole word (`Revolut EUR`, `Card · usd`), so a
 * detail line under it need not repeat the code. Elsewhere the code stays, keeping same-named accounts apart.
 */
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

export function summaryTitle(summary: Pick<BankImportSummary, 'filesCount'>) {
  return `Imported ${plural(summary.filesCount, 'file')}`;
}

/** An import's first line in the Imports list: `3 files · 212 new`, `1 file · nothing new`. */
export function importHeadline(summary: Pick<BankImportSummary, 'filesCount' | 'rowsAdded'>) {
  const files = plural(summary.filesCount, 'file');
  const added = summary.rowsAdded === 0 ? 'nothing new' : `${formatCount(summary.rowsAdded)} new`;
  return `${files} · ${added}`;
}

export function possibleDuplicates(count: number) {
  return plural(count, 'possible duplicate');
}

/**
 * What removing an import does, as the API does it: the rows it still owns go (rows bank sync has taken over are
 * no longer its own), and an account it created goes once no other import's rows are in it.
 */
export function removeDescription(
  summary: Pick<BankImportSummary, 'rowsAdded' | 'accounts'>,
  {
    intoSyncedAccount,
    nameOf,
    remindedOf = () => false,
  }: {
    intoSyncedAccount: boolean;
    nameOf: (account: BankImportAccount) => string;
    /** The account's import reminder is on, so it goes with the account. */
    remindedOf?: (account: BankImportAccount) => boolean;
  },
) {
  const added = summary.rowsAdded;
  const accounts = summary.accounts.filter((account) => account.removedWithImport);
  const removed = accounts.map(nameOf);
  const reminded = accounts.filter(remindedOf).map(nameOf);
  return [
    removedRows(added),
    intoSyncedAccount && added > 0 && 'Any that bank sync has picked up since then are kept.',
    removed.length === 1 &&
      (reminded.length === 1
        ? `${removed[0]} and its monthly import reminder are removed with it.`
        : `${removed[0]} is removed with it.`),
    removed.length > 1 && `${listNames(removed)} are removed with it.`,
    removed.length > 1 &&
      reminded.length === 1 &&
      `The monthly import reminder for ${reminded[0]} stops too.`,
    removed.length > 1 &&
      reminded.length > 1 &&
      `The monthly import reminders for ${listNames(reminded)} stop too.`,
  ]
    .filter(Boolean)
    .join(' ');
}

function listNames(names: string[]) {
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function removedRows(added: number) {
  if (added === 0) return 'It added no transactions, so none are removed.';
  if (added === 1) return 'This removes the transaction it added.';
  return `This removes the ${plural(added, 'transaction')} it added.`;
}
