import type {ReportScope} from '@wisp/contracts';

import {knowsSameAccounts} from '@/features/banking/utils/known-accounts';
import {indexOfDay} from '@/features/banking/utils/reading-days';

import type {KnownBalance, KnownBalances} from './known-balances';

export type Asked = {
  answer: KnownBalances | undefined;
  isRunning: boolean;
  hasFailed: boolean;
};

export type MissingOn = {days: ReportScope['missingDays']; on: string};

export type BalanceComparison =
  | {is: 'loading' | 'no-balance'}
  | {is: 'failed'; request: 'current' | 'earlier'}
  | {
      is: 'not-comparable';
      missing?: MissingOn;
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

const comparedDay = ({days, latest}: KnownBalances, picked: string | undefined) => {
  const known = days.filter(({cents}) => cents !== null);
  return known[indexOfDay(known, picked)] ?? known[known.length - 1] ?? latest;
};

const missingOn = ({scope}: KnownBalances, on: KnownBalance) => {
  const days = scope.missingDays.filter(
    ({bankAccountId, from, to}) =>
      from <= on.date &&
      on.date <= to &&
      on.accounts.some(({id, unknown}) => id === bankAccountId && unknown),
  );
  return days.length > 0 ? {days, on: on.date} : undefined;
};

export function balanceComparison(now: Asked, before: Asked, picked?: string): BalanceComparison {
  const loading = {is: 'loading'} as const;
  const failedCurrent = {is: 'failed', request: 'current'} as const;
  const failedEarlier = {is: 'failed', request: 'earlier'} as const;
  if (!now.answer) return now.hasFailed ? failedCurrent : loading;
  const compared = comparedDay(now.answer, picked);
  if (!compared) return {is: 'no-balance'};
  const missingNow = missingOn(now.answer, compared);
  if (missingNow) return {is: 'not-comparable', missing: missingNow};
  if (!before.answer) return before.hasFailed ? failedEarlier : loading;
  if (!areOfOneMoment(now.answer, before.answer)) {
    if (now.hasFailed) return failedCurrent;
    if (before.hasFailed) return failedEarlier;
    return now.isRunning || before.isRunning ? loading : {is: 'not-comparable'};
  }
  const {latest: earlier} = before.answer;
  if (!earlier) return {is: 'not-comparable'};
  const missingBefore = missingOn(before.answer, earlier);
  if (missingBefore) return {is: 'not-comparable', missing: missingBefore};
  if (earlier.lacksRate) return {is: 'not-comparable', lacksRate: earlier};
  if (earlier.cents === null) return {is: 'not-comparable', isUnknown: true};
  if (!knowsSameAccounts(compared.accounts, earlier.accounts)) return {is: 'not-comparable'};
  return {is: 'known', cents: earlier.cents};
}
