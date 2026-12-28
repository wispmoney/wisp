import type {BankConnection} from '@wisp/contracts';
import {Bell, CircleAlert, Clock, FileUp, ListChecks, Smartphone} from 'lucide-react';
import {type MouseEvent, useEffect} from 'react';

import {Button, TextLink} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {RowList} from '@/components/core/row-list';
import {TaskRow} from '@/components/core/task-row';
import {placeOf} from '@/components/core/use-retry';
import {useConnectBank} from '@/features/add-data/api/use-connect-bank';
import {useAddData} from '@/features/add-data/use-add-data';
import {useDismissWaitingNote} from '@/features/banking/use-waiting-note-dismissed';
import {
  formatWaitingMeanwhile,
  formatWaitingTransactions,
} from '@/features/banking/utils/formatters';
import {InstallButton} from '@/features/install/components/install-button';
import {useInstallCardDismissed, useInstallWay} from '@/features/install/use-install';
import {countLabel} from '@/features/merchants/utils/merchant-format';
import {useCloseReminderStep} from '@/hooks/use-close-reminder-step';
import type {Failure} from '@/hooks/use-held-failure';
import {useOpenerLinks} from '@/hooks/use-opener';

import {useRememberedRoom} from '../hooks/use-remembered-room';
import type {Need} from '../utils/needs';
import {rememberSectionCounts} from '../utils/section-counts';
import {HomeSection} from './home-section';

export function NeedsYou({
  needs,
  remindersFailure,
}: {
  needs: Need[];
  remindersFailure: Failure | undefined;
}) {
  const list = useRememberedRoom<HTMLUListElement>('needsRoom', needs.length > 0);
  useEffect(() => rememberSectionCounts({needs: needs.length}), [needs.length]);
  if (needs.length === 0 && !remindersFailure) return null;
  return (
    <HomeSection part='needs' action={needs.length > 0 && <NeedsCount count={needs.length} />}>
      <RowList ref={list}>
        {needs.map((need) => (
          <li key={'id' in need ? need.id : need.kind}>
            <NeedRow need={need} />
          </li>
        ))}
      </RowList>
      {remindersFailure && (
        <div className='pt-2'>
          <FailedLoad title="Couldn't check for new statements" failure={remindersFailure} />
        </div>
      )}
    </HomeSection>
  );
}

const closing = (close: () => void) => (event: MouseEvent<HTMLButtonElement>) => {
  const successor = placeOf(event.currentTarget.closest('li')!);
  close();
  requestAnimationFrame(() => successor()?.focus({preventScroll: true}));
};

function NeedRow({need}: {need: Need}) {
  const linkFrom = useOpenerLinks('needs');
  switch (need.kind) {
    case 'reconnect':
    case 'ending':
      return (
        <TaskRow
          icon={<CircleAlert />}
          urgent
          title={`Reconnect ${need.connection.aspspName}`}
          detail={
            need.kind === 'ending'
              ? `Its access ends ${need.ends}`
              : 'Its access ended, so it no longer syncs'
          }
          action={<Reconnect connection={need.connection} />}
        />
      );
    case 'import':
      return (
        <TaskRow
          icon={<FileUp />}
          urgent
          title={`Import your ${need.name} statement`}
          detail={`Last imported ${need.days.toLocaleString()} days ago`}
          action={<Import />}
        />
      );
    case 'uncategorized':
      return (
        <TaskRow
          icon={<ListChecks />}
          title={countLabel(need.count, 'uncategorized transaction')}
          detail='Choose their categories'
          action={
            <TextLink
              {...linkFrom('uncategorized', {to: '/transactions', search: {uncategorized: true}})}
            >
              Categorize
            </TextLink>
          }
        />
      );
    case 'waiting':
      return <WaitingRow need={need} />;
    case 'reminder':
      return <ReminderRow />;
    case 'install':
      return <InstallRow />;
  }
}

function WaitingRow({need}: {need: Extract<Need, {kind: 'waiting'}>}) {
  const linkFrom = useOpenerLinks('needs');
  const dismiss = useDismissWaitingNote();
  return (
    <TaskRow
      icon={<Clock />}
      title={formatWaitingTransactions(need.count, need.until)}
      detail={formatWaitingMeanwhile(need.count)}
      action={
        <TextLink {...linkFrom('waiting', {to: '/transactions', search: {waiting: true}})}>
          Show
        </TextLink>
      }
      onClose={closing(() => dismiss(need.last))}
    />
  );
}

function ReminderRow() {
  const linkFrom = useOpenerLinks('needs');
  const close = useCloseReminderStep();
  return (
    <TaskRow
      icon={<Bell />}
      title='Set an import reminder'
      detail='Get an email when a new statement is due'
      action={<TextLink {...linkFrom('reminder', {to: '/settings/notifications'})}>Set</TextLink>}
      onClose={closing(close)}
    />
  );
}

function Reconnect({connection}: {connection: BankConnection}) {
  const {reconnect, isStarting} = useConnectBank();
  return (
    <Button
      variant='soft'
      busy={isStarting}
      busyLabel='Starting…'
      onClick={() => void reconnect(connection)}
    >
      Reconnect
    </Button>
  );
}

function Import() {
  const {openImport} = useAddData();
  return (
    <Button variant='soft' onClick={(event) => openImport(event)}>
      Import
    </Button>
  );
}

function InstallRow() {
  const way = useInstallWay();
  const {dismiss} = useInstallCardDismissed();
  return (
    <TaskRow
      icon={<Smartphone />}
      title='Add Wisp to your Home Screen'
      detail='Opens from its own icon, without the address bar'
      action={<InstallButton way={way} trigger={<Button variant='text'>Add</Button>} />}
      onClose={closing(dismiss)}
    />
  );
}

export function NeedsCount({count}: {count: number}) {
  return <span className='mr-0.75 text-detail text-ink-quiet tabular-nums'>{count}</span>;
}
