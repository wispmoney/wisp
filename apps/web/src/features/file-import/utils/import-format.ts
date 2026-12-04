import type {BankImportSummary} from '@wisp/contracts';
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
  title: 'Some days are missing',
  description:
    "These statements skip some days, so the transactions from those days aren't in Wisp. Everything else was imported. Import the statements for these days to add them.",
};

export function missingAmount(amount: string, currency: string) {
  return `${formatCurrency(Number(amount), currency)} missing`;
}

export function summaryTitle(summary: Pick<BankImportSummary, 'filesCount' | 'undoneAt'>) {
  if (summary.undoneAt) return 'Import undone';
  return `Imported ${plural(summary.filesCount, 'file')}`;
}

export function isNothingNew(
  summary: Pick<
    BankImportSummary,
    'rowsAdded' | 'rowsDoubtful' | 'rowsNotInBank' | 'rowsRemovedBySync'
  >,
) {
  return (
    summary.rowsAdded === 0 &&
    summary.rowsDoubtful === 0 &&
    summary.rowsNotInBank === 0 &&
    summary.rowsRemovedBySync === 0
  );
}

export function nothingNewCopy(
  summary: Pick<BankImportSummary, 'filesCount' | 'rowsAlreadyPresent'>,
) {
  const files = summary.filesCount === 1 ? 'this file' : 'these files';
  const count = summary.rowsAlreadyPresent;
  return {
    title: `Nothing new in ${files}`,
    description: alreadyInWisp(count, files),
  };
}

function alreadyInWisp(count: number, files: string) {
  if (count === 0) return `There are no transactions in ${files}.`;
  if (count === 1) return 'The only transaction is already in Wisp.';
  return `All ${formatCount(count)} transactions are already in Wisp.`;
}

/**
 * An import's first line in the Imports list: `3 files · 212 new`, `1 file · nothing new`. An undone import shows only
 * its files (`1 file`), since the rows it added are gone.
 */
export function importHeadline(
  summary: Pick<BankImportSummary, 'filesCount' | 'rowsAdded' | 'undoneAt'>,
) {
  const files = plural(summary.filesCount, 'file');
  if (summary.undoneAt) return files;
  const added = summary.rowsAdded === 0 ? 'nothing new' : `${formatCount(summary.rowsAdded)} new`;
  return `${files} · ${added}`;
}

export function needALook(count: number) {
  return `${formatCount(count)} ${count === 1 ? 'needs' : 'need'} a look`;
}

/**
 * What undoing an import does, as the API does it: the rows it still owns go (rows bank sync has taken over are
 * no longer its own), and an account it created goes once no other import's rows are in it.
 */
export function undoDescription(
  summary: Pick<BankImportSummary, 'rowsAdded' | 'accounts'>,
  {intoSyncedAccount}: {intoSyncedAccount: boolean},
) {
  const added = summary.rowsAdded;
  const created = summary.accounts.filter((account) => account.created).length;
  return [
    removedRows(added),
    intoSyncedAccount && added > 0 && 'Any that bank sync has picked up since then are kept.',
    created === 1 &&
      'The account it created is removed too, unless another import also added transactions to it.',
    created > 1 &&
      'The accounts it created are removed too, unless another import also added transactions to them.',
  ]
    .filter(Boolean)
    .join(' ');
}

function removedRows(added: number) {
  if (added === 0) return 'It added no transactions, so none are removed.';
  if (added === 1) return 'This removes the transaction it added.';
  return `This removes the ${plural(added, 'transaction')} it added.`;
}

export function undoneTitle(undoneAt: string) {
  return `This import was undone ${undoneWhen(undoneAt)}`;
}

function undoneWhen(undoneAt: string) {
  const date = parseISO(undoneAt);
  if (isToday(date)) return 'today';
  if (isYesterday(date)) return 'yesterday';
  return `on ${formatShortDate(undoneAt)}`;
}

export function undoneDescription(
  summary: Pick<BankImportSummary, 'rowsAdded'>,
  {intoSyncedAccount}: {intoSyncedAccount: boolean},
) {
  if (summary.rowsAdded === 0) return "It hadn't added any transactions, so none were removed.";
  const removed =
    summary.rowsAdded === 1
      ? 'The transaction it added was removed'
      : 'The transactions it added were removed';
  return intoSyncedAccount
    ? `${removed}, except any that bank sync had picked up by then.`
    : `${removed}.`;
}
