import type {BankImportSummary} from '@wisp/contracts';
import {useEffect, useEffectEvent, useState} from 'react';

import {useImportReminders} from '@/features/banking/api/import-reminders';

import {useBankImportDecidedRows} from '../api/use-bank-import-doubtful-rows';
import {useKnownAccounts} from './use-known-accounts';

const LONGEST_WAIT = 1000;

type Reminders = ReturnType<typeof useImportReminders>;

export const lacksReminder = ({data}: Reminders, accountIds: readonly string[]) =>
  accountIds.some((id) => !data?.some(({bankAccountId}) => bankAccountId === id));

export function useSummaryReads(summary: BankImportSummary) {
  const matches = useBankImportDecidedRows(summary.id);
  const {known, isFetching} = useKnownAccounts();
  const reminders = useImportReminders();
  const reminderAccountIds = summary.accounts
    .filter(({id, created}) => created || known.get(id)?.synced !== true)
    .map(({id}) => id);
  const [phase, setPhase] = useState<'waiting' | 'complete' | 'without matches'>('waiting');
  const isWaiting = phase === 'waiting';
  const isLoadingMatches = matches.isPending && matches.fetchStatus === 'fetching';
  const isLoadingAccounts = isFetching && summary.accounts.some(({id}) => !known.has(id));
  const isLoadingReminders = reminders.isFetching && lacksReminder(reminders, reminderAccountIds);
  if (isWaiting && !isLoadingMatches && !isLoadingAccounts && !isLoadingReminders)
    setPhase('complete');
  const [hasReminder, setHasReminder] = useState(false);
  if (!isWaiting && !hasReminder && reminderAccountIds.length > 0) setHasReminder(true);
  const stopWaiting = useEffectEvent(() =>
    setPhase(isLoadingMatches ? 'without matches' : 'complete'),
  );
  useEffect(() => {
    if (!isWaiting) return;
    const timer = window.setTimeout(stopWaiting, LONGEST_WAIT);
    return () => window.clearTimeout(timer);
  }, [isWaiting]);
  return {
    known,
    matches,
    reminders,
    reminderAccountIds,
    hasReminder,
    isWaiting,
    keepsRoom: phase === 'without matches',
  };
}

export type SummaryReads = ReturnType<typeof useSummaryReads>;
