import {type QueryClient, useQuery, useQueryClient} from '@tanstack/react-query';
import type {DataCoverage, ScopedSpendingPace} from '@wisp/contracts';
import {useEffect, useMemo, useState} from 'react';

import {dataCoverageQueryOptions, lastCoverage} from '@/features/banking/api/data-coverage';
import {useAccountNames} from '@/features/banking/api/use-account-names';
import {canLeaveOut, reachableNotes, startedInWindow} from '@/features/banking/utils/scope-notes';

import {rememberSectionCounts} from '../utils/section-counts';
import {FRESHNESS} from './use-home-reads';
import {type HomeScope, lastSpending, type useSpendingReading} from './use-spending-reading';

type Reading = ReturnType<typeof useSpendingReading>;

type LastVisit = {
  coverage: DataCoverage;
  pace: ScopedSpendingPace;
  names: ReadonlyMap<string, string>;
};

const NO_ACCOUNTS: DataCoverage['accounts'] = [];

function readLastVisit(
  queryClient: QueryClient,
  scope: HomeScope,
  names: LastVisit['names'],
): LastVisit | undefined {
  const coverage = lastCoverage(queryClient);
  const pace = lastSpending(queryClient, scope);
  return coverage && pace && names.size > 0 ? {coverage, pace, names} : undefined;
}

function countNotes(coverage: DataCoverage, {scope}: ScopedSpendingPace, today: string) {
  const behind = reachableNotes(coverage.accounts, undefined, today).filter(
    (notes) => canLeaveOut(notes) || notes.outOfDate.length > 0,
  );
  return (
    behind.length +
    startedInWindow(coverage).length +
    scope.newAccounts.length +
    scope.missingDays.length
  );
}

export function useSpendingNotes({
  today,
  scope,
  reading,
  all,
  known,
  hadNone,
  areNamesPending,
}: {
  today: string;
  scope: HomeScope;
  reading: Reading;
  all: Reading;
  known: boolean;
  hadNone: boolean;
  areNamesPending: boolean;
}) {
  const {accounts, period} = scope;
  const queryClient = useQueryClient();
  const accountNames = useAccountNames();
  const coverage = useQuery({...dataCoverageQueryOptions(today), ...FRESHNESS});
  const [lastVisit] = useState(() => readLastVisit(queryClient, scope, accountNames));
  const [hasNames, setHasNames] = useState(false);
  const [hasShown, setHasShown] = useState(false);

  const count = coverage.data && all.shown && countNotes(coverage.data, all.shown, today);
  const areNamesIn = hasNames || !areNamesPending;
  if (areNamesIn !== hasNames) setHasNames(areNamesIn);
  const isIn =
    known &&
    [all, coverage].every(({isPending, isPaused}) => !isPending || isPaused) &&
    (areNamesIn || (count === 0 && !accounts));
  const isShown = hasShown || (isIn && reading.shown !== undefined);
  if (isShown !== hasShown) setHasShown(isShown);

  const expectsNone = hadNone && !accounts;
  const last = isShown ? undefined : lastVisit;
  const current = isShown || (areNamesIn && !expectsNone) ? coverage.data : undefined;
  const covered = last?.coverage ?? current;
  const asOf = last?.coverage.to ?? today;
  const names = last?.names ?? accountNames;
  const reachable = useMemo(
    () => reachableNotes(covered?.accounts ?? NO_ACCOUNTS, accounts, asOf),
    [covered, accounts, asOf],
  );
  const startedAccounts = useMemo(() => (covered ? startedInWindow(covered) : []), [covered]);

  useEffect(() => {
    if (isShown && !period && count !== undefined) rememberSectionCounts({notes: count});
  }, [isShown, period, count]);

  return {
    coverage,
    isIn,
    isRoomKnown: isShown || covered !== undefined || expectsNone,
    shown: isShown && known ? reading.shown : undefined,
    lastPace: last?.pace,
    reachable,
    startedAccounts,
    names: (id: string) => names.get(id) ?? 'An account',
  };
}
