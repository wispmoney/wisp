import type {
  BankConnection,
  BankTransactionReviewCounts,
  ClosedTask,
  DataCoverageAccount,
} from '@wisp/contracts';

import {daysUntil} from '@/features/banking/utils/account-freshness';
import {
  getAutomaticSyncProblem,
  isConnectedBank,
  isConsentEndingSoon,
  isReauthorizationRequired,
} from '@/features/banking/utils/bank-sync-status';
import {type OpenTask, isTaskClosed, waitingTask} from '@/features/banking/utils/closed-tasks';

import type {reminderToDos} from './reminder-to-dos';

type TaskOf<Kind extends OpenTask['kind'], Facts = unknown> = {
  kind: Kind;
  open: Extract<OpenTask, {kind: Kind}>;
} & Facts;

export type Task =
  | TaskOf<'bankAccess', {bank: BankConnection; ends: string | null}>
  | TaskOf<'syncFailing', {bank: BankConnection}>
  | TaskOf<'statement', {name: string; days: number}>
  | TaskOf<'uncategorized', {count: number}>
  | TaskOf<'waiting', {count: number}>
  | TaskOf<'homeScreen'>
  | {kind: 'reminder'; open: null};

const accessTask = (bank: BankConnection, status: 'ending' | 'ended', now: number): Task => {
  const until = bank.consentValidUntil ?? null;
  return {
    kind: 'bankAccess',
    open: {kind: 'bankAccess', bankConnectionId: bank.id, status, until},
    bank,
    ends: status === 'ending' && until ? daysUntil(until, now) : null,
  };
};

const endOf = ({consentValidUntil}: BankConnection) => Date.parse(consentValidUntil ?? '');

const areOpen = (tasks: Task[], closedTasks: readonly ClosedTask[], now: number) =>
  tasks.filter(({open}) => !open || !isTaskClosed(open, closedTasks, now));

const hasEnded = (bank: BankConnection) => isConnectedBank(bank) && isReauthorizationRequired(bank);

export function urgentTasks(
  connections: BankConnection[],
  closedTasks: readonly ClosedTask[],
  now: number,
): Task[] {
  const tasks: Task[] = [
    ...connections.filter(hasEnded).map((bank) => accessTask(bank, 'ended', now)),
    ...connections
      .filter(isConsentEndingSoon)
      .sort((one, other) => endOf(one) - endOf(other))
      .map((bank) => accessTask(bank, 'ending', now)),
  ];
  for (const bank of connections)
    if (!hasEnded(bank) && getAutomaticSyncProblem(bank))
      tasks.push({
        kind: 'syncFailing',
        open: {
          kind: 'syncFailing',
          bankConnectionId: bank.id,
          lastSuccessfulSyncAt: bank.lastSuccessfulSyncAt ?? null,
        },
        bank,
      });
  return areOpen(tasks, closedTasks, now);
}

export function openTasks({
  urgent,
  now,
  reminders,
  coverage,
  counts,
  reminderStep,
  offersHomeScreen,
  closedTasks,
}: {
  urgent: Task[];
  now: number;
  reminders: ReturnType<typeof reminderToDos>;
  coverage: readonly DataCoverageAccount[];
  counts: BankTransactionReviewCounts;
  reminderStep: boolean;
  offersHomeScreen: boolean;
  closedTasks: readonly ClosedTask[];
}): Task[] {
  const tasks: Task[] = [];
  for (const {bankAccountId, importedAt, name, days} of reminders.outOfDate) {
    const covered = coverage.find((account) => account.bankAccountId === bankAccountId);
    const coveredThrough = covered?.coveredThrough ?? null;
    tasks.push({
      kind: 'statement',
      open: {kind: 'statement', bankAccountId, coveredThrough, importedAt},
      name,
      days,
    });
  }
  if (counts.uncategorized > 0 && counts.uncategorizedNewestAt)
    tasks.push({
      kind: 'uncategorized',
      open: {kind: 'uncategorized', newestAt: counts.uncategorizedNewestAt},
      count: counts.uncategorized,
    });
  const waiting = waitingTask(counts);
  if (waiting) tasks.push({kind: 'waiting', open: waiting, count: counts.waiting});
  if (reminderStep && reminders.reminderSet === false) tasks.push({kind: 'reminder', open: null});
  if (offersHomeScreen) tasks.push({kind: 'homeScreen', open: {kind: 'homeScreen'}});
  return [...urgent, ...areOpen(tasks, closedTasks, now)];
}

export function taskKey({kind, open}: Task) {
  if (open && 'bankConnectionId' in open) return `${kind} ${open.bankConnectionId}`;
  return open && 'bankAccountId' in open ? `${kind} ${open.bankAccountId}` : kind;
}

export const strongestTone = (tasks: Task[]) =>
  tasks.some((task) => taskTone(task) === 'negative') ? 'negative' : 'attention';

export function taskTone(task: Task): 'attention' | 'negative' | undefined {
  if (task.kind === 'bankAccess') return task.ends ? 'attention' : 'negative';
  return task.kind === 'syncFailing' ? 'attention' : undefined;
}
