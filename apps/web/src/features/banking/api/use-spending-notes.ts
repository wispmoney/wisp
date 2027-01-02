import {type Query, type QueryClient, useQuery, useQueryClient} from '@tanstack/react-query';
import type {DataCoverage, ScopedSpendingPace} from '@wisp/contracts';
import {useEffect, useMemo, useState} from 'react';

import {TOGETHER_FOR_MS, useIsInTime} from '@/hooks/use-is-in-time';
import {withoutAccountNumbers} from '@/utils/account-numbers';

import {balanceStarts, startedIn} from '../utils/balance-starts';
import {
  missingDataOf,
  reachableMissingDays,
  reachableNotes,
  startedInWindow,
} from '../utils/scope-notes';
import {dashboardQueryKeys} from './aggregate-query-keys';
import {dataCoverageQueryOptions, lastCoverage} from './data-coverage';
import {FRESHNESS, HOME_REFRESH_INTERVAL_MS} from './refresh-interval';
import type {ReportChoice} from './report-scope';
import {useRealAccountNames} from './use-account-names';
import {lastSpending, type useSpendingReading} from './use-spending-reading';

type Reading = ReturnType<typeof useSpendingReading>;
export type AccountNames = ReadonlyMap<string, string>;

export const namesFrom = (realNames: AccountNames) => (id: string) =>
  withoutAccountNumbers(realNames.get(id) ?? 'An account');

type SpendingSet = {
  scopeKey: string;
  isDrawn: boolean;
  isFailureDrawn: boolean;
  coverage: DataCoverage | undefined;
  pace: ScopedSpendingPace | undefined;
  all: ScopedSpendingPace | undefined;
  names: AccountNames;
};

function savedSet(
  queryClient: QueryClient,
  {accounts, period}: ReportChoice,
  opened: Pick<SpendingSet, 'scopeKey' | 'pace' | 'names'>,
): SpendingSet {
  const saved = {
    coverage: lastCoverage(queryClient),
    pace: opened.pace ?? lastSpending(queryClient, {accounts, period}),
    all: lastSpending(queryClient, {accounts: undefined, period}),
  };
  const isWhole = saved.coverage && saved.pace && saved.all && opened.names.size > 0;
  if (isWhole)
    return {...opened, ...saved, isDrawn: opened.pace !== undefined, isFailureDrawn: false};
  return {
    ...opened,
    isDrawn: false,
    isFailureDrawn: false,
    coverage: undefined,
    pace: undefined,
    all: undefined,
  };
}

const mayHaveNotes = ({coverage, all}: Pick<SpendingSet, 'coverage' | 'all'>) =>
  all === undefined ||
  coverage === undefined ||
  all.scope.newAccounts.length > 0 ||
  all.scope.missingDays.length > 0 ||
  startedInWindow(coverage).length > 0 ||
  reachableNotes(coverage.accounts, undefined, coverage.to).some(
    (notes) => missingDataOf(notes) !== undefined,
  );

const isDueWithRound = ({state, observers}: Query) =>
  observers.some(({options}) => options.refetchInterval) &&
  Date.now() - Math.max(state.dataUpdatedAt, state.errorUpdatedAt) >=
    HOME_REFRESH_INTERVAL_MS - TOGETHER_FOR_MS;

function readRest(queryClient: QueryClient) {
  for (const queryKey of [dashboardQueryKeys.spendingPaceRoot, dashboardQueryKeys.coverageRoot])
    void queryClient.refetchQueries({
      queryKey,
      type: 'active',
      fetchStatus: 'idle',
      predicate: isDueWithRound,
    });
}

const isSame = (one: SpendingSet, other: SpendingSet) =>
  (Object.keys(one) as (keyof SpendingSet)[]).every((key) => one[key] === other[key]);

export function useSpendingNotes({
  today,
  scope,
  periodEnd,
  reading,
  all,
  isCurrencyKnown,
  isAccepted,
  hadNotes,
  areNamesRead,
  isInTime,
}: {
  today: string;
  scope: ReportChoice;
  periodEnd?: string;
  reading: Reading;
  all: Reading;
  isCurrencyKnown: boolean;
  isAccepted: (pace: ScopedSpendingPace) => boolean;
  hadNotes: boolean;
  areNamesRead: boolean;
  isInTime: boolean;
}) {
  const {accounts, period} = scope;
  const queryClient = useQueryClient();
  const names = useRealAccountNames();
  const coverage = useQuery({...dataCoverageQueryOptions(today), ...FRESHNESS});
  const scopeKey = JSON.stringify([today, accounts, period]);
  const [held, setHeld] = useState(() =>
    savedSet(queryClient, scope, {scopeKey, pace: reading.pace, names}),
  );

  const next: SpendingSet = {
    scopeKey,
    isDrawn: true,
    isFailureDrawn: false,
    coverage: coverage.data ?? held.coverage,
    pace: reading.pace,
    all:
      all.pace ??
      lastSpending(queryClient, {accounts: undefined, period}) ??
      (all.isError ? undefined : held.all),
    names: reading.isError && held.names.size > 0 ? held.names : names,
  };
  const needsNames = accounts !== undefined || mayHaveNotes(next);
  const isReading =
    [reading, all, coverage].some(({fetchStatus}) => fetchStatus === 'fetching') ||
    (needsNames && !areNamesRead);
  const isAwaited =
    [reading, all].some(({fetchStatus}) => fetchStatus === 'fetching') ||
    (coverage.fetchStatus === 'fetching' && coverage.failureCount === 0) ||
    (needsNames && !areNamesRead);
  const isRoundInTime = useIsInTime(isReading ? scopeKey : null);
  useEffect(() => {
    if (isReading) readRest(queryClient);
  }, [isReading, queryClient]);
  const isRoundOver = !isReading || (!isRoundInTime && reading.fetchStatus !== 'fetching');
  const isUsable = isCurrencyKnown && reading.pace !== undefined && isAccepted(reading.pace);
  const expectsNotes = hadNotes || accounts !== undefined;
  const hasNotesOfFailure =
    reading.isError && coverage.fetchStatus !== 'fetching' && (!needsNames || areNamesRead);
  const latest = (): SpendingSet => {
    if (isUsable && isRoundOver) return next;
    if (isUsable && held.scopeKey !== scopeKey)
      return {...next, coverage: held.coverage ?? coverage.data, all: held.all};
    if (!held.pace && !held.isFailureDrawn && expectsNotes && (!isInTime || hasNotesOfFailure))
      return {...held, isFailureDrawn: true, coverage: next.coverage, names: next.names};
    return held;
  };
  const found = latest();
  const set = isSame(held, found) ? held : found;
  if (set !== held) setHeld(set);

  const isRoomKnown = set.pace !== undefined || !expectsNotes || set.scopeKey !== scopeKey;
  const covered = set.coverage;
  const reachable = useMemo(
    () => (covered ? reachableNotes(covered.accounts, accounts, covered.to, periodEnd) : []),
    [covered, accounts, periodEnd],
  );
  const {start, end} = set.pace ?? {};
  const missingRooms = useMemo(
    () =>
      covered && start && end
        ? reachableMissingDays(covered.accounts, reachable, {start, end})
        : [],
    [covered, reachable, start, end],
  );
  const startedAccounts = useMemo(() => (covered ? startedInWindow(covered) : []), [covered]);
  const startedBalances = useMemo(
    () => balanceStarts(covered?.accounts ?? [], accounts),
    [covered, accounts],
  );

  const hasNotes =
    set.isDrawn && all.pace && set.all && set.coverage ? mayHaveNotes(set) : undefined;
  const isOfScope = set.scopeKey === scopeKey;
  const hasFigures = set.isDrawn && isOfScope && isUsable;
  return {
    coverage,
    hasNotes,
    isRoomKnown,
    hasRoom: isOfScope && set.pace !== undefined,
    areAnswersIn: !isAwaited,
    isFailureSettled: !expectsNotes || !isInTime || hasNotesOfFailure,
    pace: hasFigures && set.pace && isAccepted(set.pace) ? set.pace : undefined,
    shown: set.isDrawn && isCurrencyKnown ? set.pace : undefined,
    room: set.pace ? [set.pace] : [],
    unscoped: accounts && set.all,
    reachable,
    missingRooms,
    startedAccounts,
    startedBalances,
    startedLately: covered
      ? startedIn(startedBalances, {start: covered.from, end: covered.to})
      : [],
    accountNames: set.names,
    names: namesFrom(set.names),
  };
}
