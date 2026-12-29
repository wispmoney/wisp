import {useQuery} from '@tanstack/react-query';
import type {ClosedTask, DataCoverageAccount} from '@wisp/contracts';
import {useMemo} from 'react';

import {useClosedTasks} from '@/features/banking/api/closed-tasks';
import {dataCoverageQueryOptions} from '@/features/banking/api/data-coverage';
import {useImportReminders} from '@/features/banking/api/import-reminders';
import {useAccountNames} from '@/features/banking/api/use-account-names';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {useOffersHomeScreen} from '@/features/install/use-install';
import {compareWithAccounts} from '@/features/notifications/utils/import-reminder-accounts';
import {useBankSync, useImportReminderStep} from '@/hooks/use-current-account';
import {type Failure, type Read, useHeldFailure} from '@/hooks/use-held-failure';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {useLocalDate} from '@/hooks/use-local-date';
import {useNow} from '@/hooks/use-now';
import {knowledgeOf} from '@/utils/knowledge';

import {reminderToDos} from '../utils/reminder-to-dos';
import {type Task, openTasks, urgentTasks} from '../utils/tasks';

const NO_REMINDERS = {outOfDate: [], reminderSet: undefined};
const NONE_CLOSED: ClosedTask[] = [];
const NO_TASKS: Task[] = [];
const NONE_COVERED: DataCoverageAccount[] = [];

export function useTasks() {
  const now = useNow();
  const {reviewCounts, ...countsRead} = useGetBankTransactionReviewCounts();
  const {bankConnections: connections, ...connectionsRead} = useGetAllBankConnections();
  const {data: closedTasks, ...closedRead} = useClosedTasks();
  const closedFailure = useHeldFailure({...closedRead, data: closedTasks});
  const imports = useBankImports();
  const names = useAccountNames();
  const reminders = useImportReminders({enabled: imports.state === 'on'});
  const list = reminders.data;
  const hasOutOfDate = list?.some(({outOfDate}) => outOfDate) ?? false;
  const coverage = useQuery({...dataCoverageQueryOptions(useLocalDate()), enabled: hasOutOfDate});
  const covered = hasOutOfDate ? coverage.data?.accounts : NONE_COVERED;
  const isListed =
    knowledgeOf(reminders) === 'known' && (!hasOutOfDate || knowledgeOf(coverage) === 'known');
  const {differ, lacksReminder} = compareWithAccounts(list, connections);
  const bankSync = useBankSync();
  const reminderStep = useImportReminderStep();
  const offersHomeScreen = useOffersHomeScreen(useIsMobile());

  const remindersFailure = useRemindersFailure(imports, reminders, {
    lacksReminder,
    isMissing: covered === undefined || differ,
    reads: [coverage, connectionsRead],
  });
  const noReminders = imports.state === 'off' || remindersFailure !== undefined;
  const known = closedTasks ?? (closedFailure ? NONE_CLOSED : undefined);
  const urgent = useMemo(
    () => (connections && known ? urgentTasks(bankSync ? connections : [], known, now) : NO_TASKS),
    [connections, known, bankSync, now],
  );
  const tasks = useMemo(() => {
    if (!reviewCounts || !connections || !closedTasks) return undefined;
    if (!isListed && !noReminders) return undefined;
    return openTasks({
      urgent,
      now,
      reminders: isListed ? reminderToDos(list!, connections, now, names) : NO_REMINDERS,
      coverage: covered ?? NONE_COVERED,
      counts: reviewCounts,
      reminderStep,
      offersHomeScreen,
      closedTasks,
    });
  }, [
    connections,
    closedTasks,
    reviewCounts,
    isListed,
    list,
    covered,
    noReminders,
    urgent,
    names,
    now,
    reminderStep,
    offersHomeScreen,
  ]);
  const importReads = imports.state === 'off' ? [] : [imports, reminders];
  const failure = useHeldFailure(
    {...countsRead, data: reviewCounts},
    {section: {missing: !tasks, reads: [connectionsRead, closedRead, ...importReads]}},
  );
  const isCounted = imports.state === 'off' || (isListed && !differ);
  const total = isCounted ? tasks?.length : undefined;
  return {tasks, total, urgent, failure, remindersFailure};
}

function useRemindersFailure(
  imports: ReturnType<typeof useBankImports>,
  reminders: ReturnType<typeof useImportReminders>,
  others: {lacksReminder: boolean; isMissing: boolean; reads: Read[]},
): Failure | undefined {
  const {data, isPlaceholderData, isError, error, fetchStatus, refetch} = reminders;
  const own = {
    data: others.lacksReminder ? undefined : data,
    isPlaceholderData,
    isError,
    error,
    fetchStatus,
    refetch,
  };
  const [read, other] = imports.state === 'unknown' ? [imports, own] : [own, imports];
  const failure = useHeldFailure(read, {
    countsFailedRefresh: true,
    section: {
      missing: !reminders.isSuccess || others.isMissing,
      reads: [other, ...others.reads],
    },
  });
  return imports.state === 'off' ? undefined : failure;
}
