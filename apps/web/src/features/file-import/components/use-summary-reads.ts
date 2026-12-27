import type {BankImportSummary} from '@wisp/contracts';
import {useEffect, useEffectEvent, useState} from 'react';

import {useBankImportDecidedRows} from '../api/use-bank-import-doubtful-rows';
import {useKnownAccounts} from './use-known-accounts';

const LONGEST_WAIT = 1000;

export function useSummaryReads(summary: BankImportSummary) {
  const matches = useBankImportDecidedRows(summary.id);
  const {known, isFetching} = useKnownAccounts();
  const [phase, setPhase] = useState<'waiting' | 'complete' | 'without matches'>('waiting');
  const isWaiting = phase === 'waiting';
  const isLoadingMatches = matches.isPending && matches.fetchStatus === 'fetching';
  const isLoadingAccounts = isFetching && summary.accounts.some(({id}) => !known.has(id));
  if (isWaiting && !isLoadingMatches && !isLoadingAccounts) setPhase('complete');
  const stopWaiting = useEffectEvent(() =>
    setPhase(isLoadingMatches ? 'without matches' : 'complete'),
  );
  useEffect(() => {
    if (!isWaiting) return;
    const timer = window.setTimeout(stopWaiting, LONGEST_WAIT);
    return () => window.clearTimeout(timer);
  }, [isWaiting]);
  return {known, matches, isWaiting, keepsRoom: phase === 'without matches'};
}

export type SummaryReads = ReturnType<typeof useSummaryReads>;
