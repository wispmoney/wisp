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
  | {is: 'not-comparable'; missingDays?: ReportScope['missingDays']; lacksRate?: KnownBalance}
  | {is: 'known'; cents: number};

const rowsOf = ({accounts}: KnownBalance) =>
  accounts
    .map(({id}) => id)
    .sort()
    .join();

export const areOfOneMoment = (now: KnownBalances | undefined, before: KnownBalances | undefined) =>
  !now?.latest || !before?.latest || rowsOf(now.latest) === rowsOf(before.latest);

export function balanceComparison(now: Asked, before: Asked): BalanceComparison {
  const loading = {is: 'loading'} as const;
  const failedCurrent = {is: 'failed', request: 'current'} as const;
  const failedEarlier = {is: 'failed', request: 'earlier'} as const;
  if (!now.answer) return now.hasFailed ? failedCurrent : loading;
  const {latest, scope} = now.answer;
  if (!latest) return {is: 'no-balance'};
  if (scope.missingDays.length > 0) return {is: 'not-comparable', missingDays: scope.missingDays};
  if (!before.answer) return before.hasFailed ? failedEarlier : loading;
  if (!areOfOneMoment(now.answer, before.answer)) {
    if (now.hasFailed) return failedCurrent;
    if (before.hasFailed) return failedEarlier;
    return now.isRunning || before.isRunning ? loading : {is: 'not-comparable'};
  }
  const {latest: earlier, scope: earlierScope} = before.answer;
  if (earlierScope.missingDays.length > 0)
    return {is: 'not-comparable', missingDays: earlierScope.missingDays};
  if (!earlier) return {is: 'not-comparable'};
  if (earlier.lacksRate) return {is: 'not-comparable', lacksRate: earlier};
  if (earlier.cents === null || !knowsSameAccounts(latest.accounts, earlier.accounts))
    return {is: 'not-comparable'};
  return {is: 'known', cents: earlier.cents};
}
