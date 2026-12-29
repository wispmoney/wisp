import type {BankConnection} from '@wisp/contracts';
import {Bell, CircleAlert, Clock, FileUp, ListChecks, RefreshCwOff, Smartphone} from 'lucide-react';
import {type ComponentProps, type MouseEvent, useEffect, useRef, useState} from 'react';

import {RowList} from '@/components/core/row-list';
import {TaskRow} from '@/components/core/task-row';
import {placeOf, useFollowFocus} from '@/components/core/use-retry';
import {useConnectBank} from '@/features/add-data/api/use-connect-bank';
import {useCloseTask} from '@/features/banking/api/closed-tasks';
import {
  formatWaitingMeanwhile,
  formatWaitingTransactions,
  unbrokenDate,
} from '@/features/banking/utils/formatters';
import type {InstallPress} from '@/features/install/components/use-install-steps';
import {installGuide} from '@/features/install/utils/install-guide';
import {type PageLink, useOpenerLinks} from '@/hooks/use-opener';
import {countLabel} from '@/utils/count-label';
import {guardsNextPress} from '@/utils/double-press';
import {opensNewTab} from '@/utils/opens-new-tab';

import {useCloseReminderStep} from '../api/use-close-reminder-step';
import {type Task, isUrgent, taskKey} from '../utils/tasks';

export type TaskActions = {
  onLeave: () => void;
  onImport: () => void;
  installPress: InstallPress | undefined;
};

export function TaskList({tasks, ...actions}: TaskActions & {tasks: Task[]}) {
  const closing = useClosing();
  return (
    <RowList>
      {tasks.map((task) => (
        <li key={taskKey(task)}>
          <TaskItem
            task={task}
            isBack={closing.back === taskKey(task)}
            onClose={() => closing.close(task)}
            onLanded={closing.onLanded}
            {...actions}
          />
        </li>
      ))}
    </RowList>
  );
}

function useClosing() {
  const closeTask = useCloseTask();
  const closeReminder = useCloseReminderStep();
  const isFocusLeft = useRef<() => boolean>(() => true);
  const [back, setBack] = useState<string | null>(null);
  return {
    back,
    close: (task: Task) => {
      isFocusLeft.current = () => true;
      setBack(null);
      const onFailed = () => {
        if (isFocusLeft.current()) setBack(taskKey(task));
      };
      if (task.open) closeTask(task.open, onFailed);
      else closeReminder(onFailed);
    },
    onLanded: (landed: HTMLElement | undefined) => {
      isFocusLeft.current = () => landed?.matches(':focus') ?? false;
    },
  };
}

function nearestClose(row: HTMLElement) {
  const near = row.nextElementSibling ?? row.previousElementSibling;
  const close = near?.querySelector<HTMLElement>('[data-task-close]');
  const place = placeOf(row);
  return () => (close?.isConnected ? close : place());
}

type TaskItemProps = TaskActions & {
  task: Task;
  isBack: boolean;
  onClose: () => void;
  onLanded: (landed: HTMLElement | undefined) => void;
};

function TaskItem({task, isBack, onClose, onLanded, ...actions}: TaskItemProps) {
  const followFocus = useFollowFocus(nearestClose);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isBack) closeButton.current?.focus({preventScroll: true});
  }, [isBack]);
  const row = {
    urgent: isUrgent(task),
    closeRef: closeButton,
    onClose: (event: MouseEvent<HTMLButtonElement>) => {
      followFocus(event.currentTarget.closest('li')!, onLanded);
      guardsNextPress();
      onClose();
    },
  };
  return <TaskWords task={task} row={row} {...actions} />;
}

type Row = Pick<ComponentProps<typeof TaskRow>, 'urgent' | 'closeRef' | 'onClose'>;

function TaskWords({
  task,
  row,
  onLeave,
  onImport,
  installPress,
}: TaskActions & {task: Task; row: Row}) {
  const links = useOpenerLinks('to-do');
  const linkTo = (link: PageLink) => {
    const opener = links('open', link);
    return {
      ...opener,
      onClick: (event: MouseEvent) => {
        if (!opensNewTab(event)) onLeave();
        opener.onClick(event);
      },
    };
  };
  switch (task.kind) {
    case 'bankAccess':
      return <ReconnectRow bank={task.bank} ends={task.ends} row={row} />;
    case 'syncFailing': {
      const since = task.bank.lastSuccessfulSyncAt;
      return (
        <TaskRow
          {...row}
          icon={<RefreshCwOff />}
          title={`${task.bank.aspspName} doesn't sync`}
          detail={
            since
              ? `No updates since ${unbrokenDate(since)}. Wisp keeps trying.`
              : 'Wisp keeps trying.'
          }
          action={{label: 'Show', link: linkTo({to: '/accounts'})}}
        />
      );
    }
    case 'statement':
      return (
        <TaskRow
          {...row}
          icon={<FileUp />}
          title={`Import your ${task.name} statement`}
          detail={`Last imported ${task.days.toLocaleString()} days ago`}
          action={{label: 'Import', press: {onClick: onImport}}}
        />
      );
    case 'uncategorized':
      return (
        <TaskRow
          {...row}
          icon={<ListChecks />}
          title={countLabel(task.count, 'uncategorized transaction')}
          detail='Choose their categories'
          action={{
            label: 'Categorize',
            link: linkTo({to: '/transactions', search: {uncategorized: true}}),
          }}
        />
      );
    case 'waiting':
      return (
        <TaskRow
          {...row}
          icon={<Clock />}
          title={formatWaitingTransactions(task.count, task.open.until)}
          detail={formatWaitingMeanwhile(task.count)}
          action={{label: 'Show', link: linkTo({to: '/transactions', search: {waiting: true}})}}
        />
      );
    case 'reminder':
      return (
        <TaskRow
          {...row}
          icon={<Bell />}
          title='Set an import reminder'
          detail='Get an email when a new statement is due'
          action={{label: 'Set', link: linkTo({to: '/settings/notifications'})}}
        />
      );
    case 'homeScreen':
      return (
        <TaskRow
          {...row}
          icon={<Smartphone />}
          title='Add Wisp to your home screen'
          detail={
            installGuide()?.mayBeShortcut
              ? 'Opens from its own icon'
              : 'Opens from its own icon, without the address bar'
          }
          action={installPress && {label: 'Add', press: installPress}}
        />
      );
  }
}

function ReconnectRow({bank, ends, row}: {bank: BankConnection; ends: string | null; row: Row}) {
  const {reconnect, isStarting} = useConnectBank();
  return (
    <TaskRow
      {...row}
      icon={<CircleAlert />}
      title={`Reconnect ${bank.aspspName}`}
      detail={ends ? `Its access ends ${ends}` : 'Its access ended, so it no longer syncs'}
      action={{
        label: 'Reconnect',
        press: {
          busy: isStarting,
          busyLabel: 'Starting…',
          onClick: () => void reconnect(bank),
        },
      }}
    />
  );
}
