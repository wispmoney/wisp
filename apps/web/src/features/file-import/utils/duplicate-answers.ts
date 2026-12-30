import type {
  BankImportDecidedRow,
  BankImportDoubtfulCandidate,
  BankImportDoubtfulRow,
  BankImportFileRow,
  ResolveBankImportDoubtfulRowRequest,
} from '@wisp/contracts';
import {differenceInCalendarDays, parseISO} from 'date-fns';

import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {withoutIbans} from '@/utils/account-numbers';
import {countLabel} from '@/utils/count-label';
import {formatMoney} from '@/utils/money';

export type DuplicateAnswer = ResolveBankImportDoubtfulRowRequest;
export type DuplicateAnswers = Readonly<Record<string, DuplicateAnswer>>;

const UNNAMED = 'Transaction';

export const fileRowName = (row: BankImportFileRow) =>
  withoutIbans(row.description || row.counterpartyName || UNNAMED);

export const fileRowDate = (row: BankImportFileRow) => row.bookingDate ?? row.valueDate;

export const matchName = (match: BankImportDoubtfulCandidate) =>
  withoutIbans(match.displayDescription || match.counterpartyName || UNNAMED);

export const matchDate = (match: BankImportDoubtfulCandidate) =>
  match.transactionDate ?? match.bookingDate ?? match.valueDate;

export const amountOf = ({amount, currency}: {amount: string; currency: string}) =>
  formatMoney(amount, currency);

export function dayGap(date: string | null, fileDate: string | null) {
  if (!date || !fileDate) return null;
  const days = differenceInCalendarDays(parseISO(date), parseISO(fileDate));
  if (Number.isNaN(days)) return null;
  if (days === 0) return 'same day';
  return `${countLabel(Math.abs(days), 'day')} ${days > 0 ? 'later' : 'earlier'}`;
}

export function answerTo(row: BankImportDoubtfulRow, answers: DuplicateAnswers) {
  const answer = answers[row.id];
  const isStillThere =
    answer?.decision === 'new' || row.candidates.some(({id}) => id === answer?.transactionId);
  return isStillThere ? answer : undefined;
}

export const isMatchGone = (row: BankImportDoubtfulRow, answers: DuplicateAnswers) =>
  answers[row.id] !== undefined && !answerTo(row, answers);

export function questionAfter(
  rows: readonly BankImportDoubtfulRow[],
  answers: DuplicateAnswers,
  at: number,
) {
  const next = rows.findIndex((row, index) => index >= at && !answerTo(row, answers));
  return next < 0 ? rows.length + 1 : next + 1;
}

export function answerWords(row: BankImportDoubtfulRow, answer: DuplicateAnswer | undefined) {
  if (!answer) return 'Not answered';
  if (answer.decision === 'duplicate') return 'Already in Wisp';
  return row.importedTransactionId ? 'Keep both' : 'Add separately';
}

export function savedWords(row: BankImportDoubtfulRow, {decision}: DuplicateAnswer) {
  if (decision === 'duplicate') return 'Matched';
  return row.importedTransactionId ? 'Kept both' : 'Added separately';
}

const ANSWERS: readonly DuplicateAnswer[] = [
  {decision: 'new'},
  {decision: 'duplicate', transactionId: ''},
];

export const answerRoom = (row: BankImportDoubtfulRow) => [
  answerWords(row, undefined),
  ...ANSWERS.flatMap((answer) => [answerWords(row, answer), savedWords(row, answer)]),
];

export function decidedWords({decision, transaction}: BankImportDecidedRow) {
  if (decision === 'new')
    return transaction
      ? 'Kept as its own transaction'
      : 'Kept as its own transaction, deleted since';
  if (!transaction) return 'Matched to a transaction that was deleted since';
  return `Matched to ${matchName(transaction)} on ${formatBankTransactionCompactDate(matchDate(transaction))}`;
}

type Listed = readonly Pick<BankImportDoubtfulRow, 'id'>[];

export function placeInRest(was: Listed, rest: Listed, at: number) {
  const left = new Set(rest.map(({id}) => id));
  const before = was.slice(0, at - 1).filter(({id}) => left.has(id)).length;
  return Math.max(1, Math.min(before + 1, rest.length));
}
