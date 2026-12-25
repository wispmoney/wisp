import {type QueryClient, useQuery, useQueryClient} from '@tanstack/react-query';
import type {DataCoverage, ScopedSpendingPace} from '@wisp/contracts';
import {useEffect, useMemo, useState} from 'react';

import {dataCoverageQueryOptions, lastCoverage} from '@/features/banking/api/data-coverage';
import {useAccountNames} from '@/features/banking/api/use-account-names';
import {noteLines, reachableNotes, startedInWindow} from '@/features/banking/utils/scope-notes';

import {useIsInTime} from '../hooks/use-is-in-time';
import {rememberSectionCounts} from '../utils/section-counts';
import {FRESHNESS} from './use-home-reads';
import {type HomeScope, lastSpending, type useSpendingReading} from './use-spending-reading';

type Reading = ReturnType<typeof useSpendingReading>;
type Names = ReadonlyMap<string, string>;

type SpendingSet = {
  shownFor: string | null;
  coverage: DataCoverage | undefined;
  pace: ScopedSpendingPace | undefined;
  all: ScopedSpendingPace | undefined;
  names: Names;
};

function savedSet(
  queryClient: QueryClient,
  {accounts, period}: HomeScope,
  names: Names,
): SpendingSet | undefined {
  const coverage = lastCoverage(queryClient);
  const pace = lastSpending(queryClient, {accounts, period});
  const all = lastSpending(queryClient, {accounts: undefined, period});
  const isWhole = coverage && pace && all && names.size > 0;
  return isWhole ? {shownFor: null, coverage, pace, all, names} : undefined;
}

const hasNotes = ({coverage, all}: SpendingSet) =>
  all === undefined ||
  coverage === undefined ||
  all.scope.newAccounts.length > 0 ||
  all.scope.missingDays.length > 0 ||
  startedInWindow(coverage).length > 0 ||
  reachableNotes(coverage.accounts, undefined, coverage.to).some(
    (notes) => noteLines(notes).length > 0,
  );

const isSame = (one: SpendingSet, other: SpendingSet) =>
  one.shownFor === other.shownFor &&
  one.coverage === other.coverage &&
  one.pace === other.pace &&
  one.all === other.all &&
  one.names === other.names;

export function useSpendingNotes({
  today,
  scope,
  reading,
  all,
  isCurrencyKnown,
  accepted,
  hadNotes,
  areNamesPending,
}: {
  today: string;
  scope: HomeScope;
  reading: Reading;
  all: Reading;
  isCurrencyKnown: boolean;
  accepted: (currency: string | null) => boolean;
  hadNotes: boolean;
  areNamesPending: boolean;
}) {
  const {accounts, period} = scope;
  const queryClient = useQueryClient();
  const names = useAccountNames();
  const isInTime = useIsInTime();
  const coverage = useQuery({...dataCoverageQueryOptions(today), ...FRESHNESS});
  const [held, setHeld] = useState(() => savedSet(queryClient, scope, names));

  const shownFor = JSON.stringify([today, accounts, period]);
  const next: SpendingSet = {
    shownFor,
    coverage: coverage.data ?? held?.coverage,
    pace: reading.pace,
    all: all.pace,
    names,
  };
  const reads = [{...reading, data: reading.pace}, {...all, data: all.pace}, coverage];
  const isWhole = reads.every(
    ({data, isError, isPaused}) => data !== undefined || isError || isPaused,
  );
  const isAtRest = reads.every(({fetchStatus}) => fetchStatus !== 'fetching');
  const needsNames = accounts !== undefined || hasNotes(next);
  const isReady =
    isCurrencyKnown &&
    isWhole &&
    (!next.pace || accepted(next.pace.baseCurrency)) &&
    !(needsNames && areNamesPending && isInTime);
  const isNew = held?.shownFor !== shownFor;
  const expectsNotes = hadNotes || accounts !== undefined;
  const isUnseen = !held && isInTime && expectsNotes && !areNamesPending;
  const latest = () => {
    if (isReady && (isNew || isAtRest)) return next;
    if (isUnseen && coverage.data)
      return {...next, shownFor: null, pace: undefined, all: undefined};
    return held;
  };
  const found = latest();
  const set = held && found && isSame(held, found) ? held : found;
  if (set !== held) setHeld(set);

  const isShown = set !== undefined && set.shownFor !== null;
  const isRoomKnown = isShown || set?.pace !== undefined || !expectsNotes;
  const covered = set?.coverage;
  const reachable = useMemo(
    () => (covered ? reachableNotes(covered.accounts, accounts, covered.to) : []),
    [covered, accounts],
  );
  const startedAccounts = useMemo(() => (covered ? startedInWindow(covered) : []), [covered]);

  const remembers = isShown && !period && set.all && set.coverage ? hasNotes(set) : undefined;
  useEffect(() => {
    if (remembers !== undefined) rememberSectionCounts({hasNotes: Number(remembers)});
  }, [remembers]);

  const isCurrent = set?.shownFor === shownFor && reading.pace !== undefined;
  return {
    coverage,
    isRoomKnown,
    pace: isCurrent && set.pace && accepted(set.pace.baseCurrency) ? set.pace : undefined,
    shown: isShown && isCurrencyKnown ? set.pace : undefined,
    room: [set?.pace, accounts && set?.all].filter((of) => of !== undefined),
    unscoped: accounts && set?.all,
    reachable,
    startedAccounts,
    names: (id: string) => set?.names.get(id) ?? 'An account',
  };
}
