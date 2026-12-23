import type {BankConnection} from '@wisp/contracts';
import {useMemo} from 'react';

import {useAccountNames} from '@/features/banking/api/use-account-names';
import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {useWaitingNoteDismissed} from '@/features/banking/use-waiting-note-dismissed';
import {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {useInstallCard} from '@/features/install/use-install';
import {useImportReminders} from '@/features/notifications/api/use-import-reminders';
import {useBankSync, useImportReminderStep} from '@/hooks/use-current-account';
import {useIsMobile} from '@/hooks/use-is-mobile';

import {needsOf} from '../utils/needs';
import {reminderToDos} from '../utils/reminder-to-dos';

const NO_REMINDERS = {outOfDate: [], reminderSet: undefined};

export function useNeeds({
  connections,
  connectionsFailed,
  now,
}: {
  connections: BankConnection[] | undefined;
  connectionsFailed: boolean;
  now: number;
}) {
  const {reviewCounts, isError, error, refetch} = useGetBankTransactionReviewCounts();
  const imports = useBankImports();
  const names = useAccountNames();
  const reminders = useImportReminders({enabled: imports.state === 'on'});
  const bankSync = useBankSync();
  const reminderStep = useImportReminderStep();
  const waitingClosed = useWaitingNoteDismissed(reviewCounts);
  const install = useInstallCard(useIsMobile());

  const noReminders =
    imports.state === 'off' ||
    (imports.state === 'unknown' && imports.isError) ||
    reminders.isError ||
    connectionsFailed;
  const list = reminders.data;
  const needs = useMemo(() => {
    const banks = connections ?? (connectionsFailed ? [] : undefined);
    if (!reviewCounts || !banks || (!list && !noReminders)) return undefined;
    return needsOf({
      connections: bankSync ? banks : [],
      now,
      reminders: list ? reminderToDos(list, banks, now, names) : NO_REMINDERS,
      counts: reviewCounts,
      waitingClosed,
      reminderStep,
      install,
    });
  }, [
    connections,
    connectionsFailed,
    reviewCounts,
    list,
    noReminders,
    bankSync,
    names,
    now,
    waitingClosed,
    reminderStep,
    install,
  ]);
  return {
    needs,
    failure: isError ? {error, retry: () => refetch()} : undefined,
    remindersFailure: remindersFailure(imports, reminders),
  };
}

function remindersFailure(
  imports: ReturnType<typeof useBankImports>,
  reminders: ReturnType<typeof useImportReminders>,
) {
  if (imports.state === 'unknown' && imports.isError)
    return {error: imports.error, retry: () => imports.refetch()};
  if (reminders.isError && !reminders.data)
    return {error: reminders.error, retry: () => reminders.refetch()};
  return undefined;
}
