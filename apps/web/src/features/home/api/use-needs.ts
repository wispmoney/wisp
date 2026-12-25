import type {BankConnection} from '@wisp/contracts';
import {useMemo} from 'react';

import {useImportReminders} from '@/features/banking/api/import-reminders';
import {useAccountNames} from '@/features/banking/api/use-account-names';
import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {useWaitingNoteDismissed} from '@/features/banking/use-waiting-note-dismissed';
import {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {useInstallCard} from '@/features/install/use-install';
import {useBankSync, useImportReminderStep} from '@/hooks/use-current-account';
import {type Failure, type Read, useHeldFailure} from '@/hooks/use-held-failure';
import {useIsMobile} from '@/hooks/use-is-mobile';

import {needsOf} from '../utils/needs';
import {reminderToDos} from '../utils/reminder-to-dos';

const NO_REMINDERS = {outOfDate: [], reminderSet: undefined};

export function useNeeds({
  connections,
  connectionsRead,
  connectionsFailed,
  now,
}: {
  connections: BankConnection[] | undefined;
  connectionsRead: Read;
  connectionsFailed: boolean;
  now: number;
}) {
  const {reviewCounts, ...countsRead} = useGetBankTransactionReviewCounts();
  const imports = useBankImports();
  const names = useAccountNames();
  const reminders = useImportReminders({enabled: imports.state === 'on'});
  const bankSync = useBankSync();
  const reminderStep = useImportReminderStep();
  const waitingClosed = useWaitingNoteDismissed(reviewCounts);
  const install = useInstallCard(useIsMobile());

  const remindersFailure = useRemindersFailure(imports, reminders);
  const noReminders =
    imports.state === 'off' || remindersFailure !== undefined || connectionsFailed;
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
  const importReads = imports.state === 'off' ? [] : [imports, reminders];
  const failure = useHeldFailure(
    {...countsRead, data: reviewCounts},
    {
      section: {missing: !needs, reads: [connectionsRead, ...importReads]},
    },
  );
  return {
    needs,
    failure,
    remindersFailure,
  };
}

function useRemindersFailure(
  imports: ReturnType<typeof useBankImports>,
  reminders: ReturnType<typeof useImportReminders>,
): Failure | undefined {
  const isChecked = imports.state === 'off' || (imports.state === 'on' && reminders.isSuccess);
  const isImportsUnknown = imports.state === 'unknown';
  const {isPlaceholderData, isError, error, fetchStatus, refetch} = reminders;
  const data = isChecked || undefined;
  const checked = {data, isPlaceholderData, isError, error, fetchStatus, refetch};
  return useHeldFailure(isImportsUnknown ? imports : checked, {
    section: {missing: !isChecked, reads: [isImportsUnknown ? reminders : imports]},
  });
}
