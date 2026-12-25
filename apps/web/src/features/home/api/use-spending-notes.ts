import {type QueryClient, useQuery, useQueryClient} from '@tanstack/react-query';
import type {DataCoverage, ScopedSpendingPace} from '@wisp/contracts';
import {useEffect, useMemo, useState} from 'react';

import {dataCoverageQueryOptions, lastCoverage} from '@/features/banking/api/data-coverage';
import {useAccountNames} from '@/features/banking/api/use-account-names';
import {noteLines, reachableNotes, startedInWindow} from '@/features/banking/utils/scope-notes';

import {rememberSectionCounts} from '../utils/section-counts';
import {FRESHNESS} from './use-home-reads';
import {type HomeScope, lastSpending, type useSpendingReading} from './use-spending-reading';

type Reading = ReturnType<typeof useSpendingReading>;
type Names = ReadonlyMap<string, string>;

type SpendingSet = {
  kind: 'saved' | 'room' | 'shown';
  scopeKey: string;
  coverage: DataCoverage | undefined;
  pace: ScopedSpendingPace | undefined;
  all: ScopedSpendingPace | undefined;
  names: Names;
};

function lastVisit(
  queryClient: QueryClient,
  {accounts, period}: HomeScope,
  today: Pick<SpendingSet, 'scopeKey' | 'pace' | 'names'>,
): SpendingSet | undefined {
  const coverage = lastCoverage(queryClient);
  const pace = today.pace ?? lastSpending(queryClient, {accounts, period});
  const all = lastSpending(queryClient, {accounts: undefined, period});
  if (!coverage || !pace || !all || today.names.size === 0) return undefined;
  return {...today, kind: today.pace ? 'shown' : 'saved', coverage, pace, all};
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
  areNamesPending,
  isInTime,
}: {
  today: string;
  scope: HomeScope;
  reading: Reading;
  all: Reading;
  isCurrencyKnown: boolean;
  accepted: (currency: string | null) => boolean;
  hadNotes: boolean;
  areNamesPending: boolean;
  isInTime: boolean;
}) {
  const {accounts, period} = scope;
  const queryClient = useQueryClient();
  const names = useAccountNames();
  const coverage = useQuery({...dataCoverageQueryOptions(today), ...FRESHNESS});
  const scopeKey = JSON.stringify([today, accounts, period]);
  const [visitKey] = useState(scopeKey);
  const isVisit = scopeKey === visitKey;
  const [held, setHeld] = useState(() =>
    lastVisit(queryClient, scope, {scopeKey, pace: reading.pace, names}),
  );

  const isNewScope = held?.kind === 'shown' && held.scopeKey !== scopeKey;
  const next: SpendingSet = {
    kind: 'shown',
    scopeKey,
    coverage: coverage.data ?? held?.coverage,
    pace: reading.pace,
    all: all.pace ?? (held?.scopeKey === scopeKey ? held.all : undefined),
    names,
  };
  const isUsable =
    isCurrencyKnown && reading.pace !== undefined && accepted(reading.pace.baseCurrency);
  const needsNames = accounts !== undefined || mayHaveNotes(next);
  const areOthersIn =
    [all, coverage].every(({fetchStatus}) => fetchStatus !== 'fetching') &&
    !(needsNames && areNamesPending);
  const isNextReady =
    isUsable &&
    (isNewScope || (reading.fetchStatus !== 'fetching' && (areOthersIn || !isInTime || !isVisit)));
  const expectsNotes = hadNotes || accounts !== undefined;
  const latest = (): SpendingSet | undefined => {
    if (isNextReady) return next;
    if (!held && !isInTime && expectsNotes)
      return {...next, kind: 'room', pace: undefined, all: undefined};
    return held;
  };
  const found = latest();
  const set = held && found && isSame(held, found) ? held : found;
  if (set !== held) setHeld(set);

  const isShown = set?.kind === 'shown';
  const isRoomKnown = isShown || set?.kind === 'saved' || !expectsNotes || !isVisit;
  const covered = set?.coverage;
  const reachable = useMemo(
    () => (covered ? reachableNotes(covered.accounts, accounts, covered.to) : []),
    [covered, accounts],
  );
  const startedAccounts = useMemo(() => (covered ? startedInWindow(covered) : []), [covered]);

  const remembers = isShown && !period && set.all && set.coverage ? mayHaveNotes(set) : undefined;
  useEffect(() => {
    if (remembers !== undefined) rememberSectionCounts({hasNotes: Number(remembers)});
  }, [remembers]);

  const hasFigures = isShown && set.scopeKey === scopeKey && isUsable;
  return {
    coverage,
    isRoomKnown,
    pace: hasFigures && set.pace && accepted(set.pace.baseCurrency) ? set.pace : undefined,
    shown: isShown && isCurrencyKnown ? set.pace : undefined,
    room: [set?.pace, accounts && set?.all].filter((of) => of !== undefined),
    unscoped: accounts && set?.all,
    reachable,
    startedAccounts,
    names: (id: string) => set?.names.get(id) ?? 'An account',
  };
}
