import type {ReportScope} from '@wisp/contracts';

import {type KnownBalance, type KnownBalances, knowsSameAccounts} from './known-balances';

export type Asked = {
  answer: KnownBalances | undefined;
  isRunning: boolean;
  hasFailed: boolean;
};

export type BalanceComparison =
  | {is: 'loading' | 'no-balance'}
  | {is: 'failed'; request: 'current' | 'earlier'}
  | {
      is: 'not-comparable';
      missingDays?: ReportScope['missingDays'];
      lacksRate?: KnownBalance;
      isUnknown?: true;
    }
  | {is: 'known'; cents: number};

const rowsOf = ({accounts}: KnownBalance) =>
  accounts
    .map(({id}) => id)
    .sort()
    .join();

export const areOfOneMoment = (now: KnownBalances | undefined, before: KnownBalances | undefined) =>
  !now?.latest || !before?.latest || rowsOf(now.latest) === rowsOf(before.latest);

const missingOn = ({latest, scope}: KnownBalances) =>
  scope.missingDays.filter(
    ({bankAccountId, from, to}) =>
      latest &&
      from <= latest.date &&
      latest.date <= to &&
      latest.accounts.some(({id, unknown}) => id === bankAccountId && unknown),
  );

export function balanceComparison(now: Asked, before: Asked): BalanceComparison {
  const loading = {is: 'loading'} as const;
  const failedCurrent = {is: 'failed', request: 'current'} as const;
  const failedEarlier = {is: 'failed', request: 'earlier'} as const;
  if (!now.answer) return now.hasFailed ? failedCurrent : loading;
  const {latest} = now.answer;
  if (!latest) return {is: 'no-balance'};
  const missingNow = missingOn(now.answer);
  if (missingNow.length > 0) return {is: 'not-comparable', missingDays: missingNow};
  if (!before.answer) return before.hasFailed ? failedEarlier : loading;
  if (!areOfOneMoment(now.answer, before.answer)) {
    if (now.hasFailed) return failedCurrent;
    if (before.hasFailed) return failedEarlier;
    return now.isRunning || before.isRunning ? loading : {is: 'not-comparable'};
  }
  const {latest: earlier} = before.answer;
  const missingBefore = missingOn(before.answer);
  if (missingBefore.length > 0) return {is: 'not-comparable', missingDays: missingBefore};
  if (!earlier) return {is: 'not-comparable'};
  if (earlier.lacksRate) return {is: 'not-comparable', lacksRate: earlier};
  if (earlier.cents === null) return {is: 'not-comparable', isUnknown: true};
  if (!knowsSameAccounts(latest.accounts, earlier.accounts)) return {is: 'not-comparable'};
  return {is: 'known', cents: earlier.cents};
}
