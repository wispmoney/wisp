import {type Query, type QueryClient, useQuery, useQueryClient} from '@tanstack/react-query';
import type {DataCoverage, ScopedSpendingPace} from '@wisp/contracts';
import {useEffect, useMemo, useState} from 'react';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {dataCoverageQueryOptions, lastCoverage} from '@/features/banking/api/data-coverage';
import {HOME_REFRESH_INTERVAL_MS} from '@/features/banking/api/refresh-interval';
import {useAccountNames} from '@/features/banking/api/use-account-names';
import {noteLines, reachableNotes, startedInWindow} from '@/features/banking/utils/scope-notes';

import {TOGETHER_FOR_MS, useIsInTime} from '../hooks/use-is-in-time';
import {rememberSectionCounts} from '../utils/section-counts';
import {FRESHNESS} from './use-home-reads';
import {type HomeScope, lastSpending, type useSpendingReading} from './use-spending-reading';

type Reading = ReturnType<typeof useSpendingReading>;
type Names = ReadonlyMap<string, string>;

type SpendingSet = {
  scopeKey: string;
  isDrawn: boolean;
  coverage: DataCoverage | undefined;
  pace: ScopedSpendingPace | undefined;
  all: ScopedSpendingPace | undefined;
  names: Names;
};

function savedSet(
  queryClient: QueryClient,
  {accounts, period}: HomeScope,
  opened: Pick<SpendingSet, 'scopeKey' | 'pace' | 'names'>,
): SpendingSet {
  const saved = {
    coverage: lastCoverage(queryClient),
    pace: opened.pace ?? lastSpending(queryClient, {accounts, period}),
    all: lastSpending(queryClient, {accounts: undefined, period}),
  };
  const isWhole = saved.coverage && saved.pace && saved.all && opened.names.size > 0;
  if (isWhole) return {...opened, ...saved, isDrawn: opened.pace !== undefined};
  return {...opened, isDrawn: false, coverage: undefined, pace: undefined, all: undefined};
}

const mayHaveNotes = ({coverage, all}: Pick<SpendingSet, 'coverage' | 'all'>) =>
  all === undefined ||
  coverage === undefined ||
  all.scope.newAccounts.length > 0 ||
  all.scope.missingDays.length > 0 ||
  startedInWindow(coverage).length > 0 ||
  reachableNotes(coverage.accounts, undefined, coverage.to).some(
    (notes) => noteLines(notes).length > 0,
  );

const isDueWithRound = ({state}: Query) =>
  Date.now() - Math.max(state.dataUpdatedAt, state.errorUpdatedAt) >=
  HOME_REFRESH_INTERVAL_MS - TOGETHER_FOR_MS;

function readRest(queryClient: QueryClient) {
  for (const queryKey of [dashboardQueryKeys.homeSpendingRoot, dashboardQueryKeys.coverageRoot])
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
  reading,
  all,
  isCurrencyKnown,
  accepted,
  hadNotes,
  areNamesRead,
  isInTime,
}: {
  today: string;
  scope: HomeScope;
  reading: Reading;
  all: Reading;
  isCurrencyKnown: boolean;
  accepted: (currency: string | null) => boolean;
  hadNotes: boolean;
  areNamesRead: boolean;
  isInTime: boolean;
}) {
  const {accounts, period} = scope;
  const queryClient = useQueryClient();
  const names = useAccountNames();
  const coverage = useQuery({...dataCoverageQueryOptions(today), ...FRESHNESS});
  const scopeKey = JSON.stringify([today, accounts, period]);
  const [held, setHeld] = useState(() =>
    savedSet(queryClient, scope, {scopeKey, pace: reading.pace, names}),
  );

  const next: SpendingSet = {
    scopeKey,
    isDrawn: true,
    coverage: coverage.data ?? held.coverage,
    pace: reading.pace,
    all: all.pace ?? lastSpending(queryClient, {accounts: undefined, period}),
    names,
  };
  const needsNames = accounts !== undefined || mayHaveNotes(next);
  const isReading =
    [reading, all, coverage].some(({fetchStatus}) => fetchStatus === 'fetching') ||
    (needsNames && !areNamesRead);
  const isRoundInTime = useIsInTime(isReading ? scopeKey : null);
  useEffect(() => {
    if (isReading) readRest(queryClient);
  }, [isReading, queryClient]);
  const isRoundOver = !isReading || (!isRoundInTime && reading.fetchStatus !== 'fetching');
  const isUsable =
    isCurrencyKnown && reading.pace !== undefined && accepted(reading.pace.baseCurrency);
  const expectsNotes = hadNotes || accounts !== undefined;
  const latest = (): SpendingSet => {
    if (isUsable && isRoundOver) return next;
    if (isUsable && held.scopeKey !== scopeKey)
      return {...next, coverage: held.coverage ?? coverage.data, all: held.all};
    if (!held.pace && !isInTime && expectsNotes) return {...held, coverage: next.coverage, names};
    return held;
  };
  const found = latest();
  const set = isSame(held, found) ? held : found;
  if (set !== held) setHeld(set);

  const isRoomKnown = set.pace !== undefined || !expectsNotes || set.scopeKey !== scopeKey;
  const covered = set.coverage;
  const reachable = useMemo(
    () => (covered ? reachableNotes(covered.accounts, accounts, covered.to) : []),
    [covered, accounts],
  );
  const startedAccounts = useMemo(() => (covered ? startedInWindow(covered) : []), [covered]);

  const remembers =
    set.isDrawn && !period && set.all && set.coverage ? mayHaveNotes(set) : undefined;
  useEffect(() => {
    if (remembers !== undefined) rememberSectionCounts({hasNotes: Number(remembers)});
  }, [remembers]);

  const hasFigures = set.isDrawn && set.scopeKey === scopeKey && isUsable;
  return {
    coverage,
    isRoomKnown,
    pace: hasFigures && set.pace && accepted(set.pace.baseCurrency) ? set.pace : undefined,
    shown: set.isDrawn && isCurrencyKnown ? set.pace : undefined,
    room: [set.pace, accounts && set.all].filter((of) => of !== undefined),
    unscoped: accounts && set.all,
    reachable,
    startedAccounts,
    names: (id: string) => set.names.get(id) ?? 'An account',
  };
}
