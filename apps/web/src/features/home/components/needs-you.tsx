import type {BankConnection} from '@wisp/contracts';
import {Bell, CircleAlert, Clock, FileUp, ListChecks, Smartphone} from 'lucide-react';
import {type MouseEvent, useEffect} from 'react';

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
import {useInstallSteps} from '@/features/install/components/use-install-steps';
import {useInstallCardDismissed, useInstallWay} from '@/features/install/use-install';
import {installGuide} from '@/features/install/utils/install-guide';
import {countLabel} from '@/features/merchants/utils/merchant-format';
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
  const {openImport} = useAddData();
  switch (need.kind) {
    case 'reconnect':
    case 'ending':
      return (
        <ReconnectRow
          connection={need.connection}
          detail={
            need.kind === 'ending'
              ? `Its access ends ${need.ends}`
              : 'Its access ended, so it no longer syncs'
          }
        />
      );
    case 'import':
      return (
        <TaskRow
          icon={<FileUp />}
          urgent
          title={`Import your ${need.name} statement`}
          detail={`Last imported ${need.days.toLocaleString()} days ago`}
          action={{label: 'Import', press: {onClick: (event) => openImport(event)}}}
        />
      );
    case 'uncategorized':
      return (
        <TaskRow
          icon={<ListChecks />}
          title={countLabel(need.count, 'uncategorized transaction')}
          detail='Choose their categories'
          action={{
            label: 'Categorize',
            link: linkFrom('uncategorized', {to: '/transactions', search: {uncategorized: true}}),
          }}
        />
      );
    case 'waiting':
      return <WaitingRow need={need} />;
    case 'reminder':
      return (
        <TaskRow
          icon={<Bell />}
          title='Set an import reminder'
          detail='Get an email when a new statement is due'
          action={{label: 'Set', link: linkFrom('reminder', {to: '/settings/notifications'})}}
        />
      );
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
      action={{
        label: 'Show',
        link: linkFrom('waiting', {to: '/transactions', search: {waiting: true}}),
      }}
      onClose={closing(() => dismiss(need.last))}
    />
  );
}

function ReconnectRow({connection, detail}: {connection: BankConnection; detail: string}) {
  const {reconnect, isStarting} = useConnectBank();
  return (
    <TaskRow
      icon={<CircleAlert />}
      urgent
      title={`Reconnect ${connection.aspspName}`}
      detail={detail}
      action={{
        label: 'Reconnect',
        press: {
          busy: isStarting,
          busyLabel: 'Starting…',
          onClick: () => void reconnect(connection),
        },
      }}
    />
  );
}

function InstallRow() {
  const way = useInstallWay();
  const {dismiss} = useInstallCardDismissed();
  const {press, steps} = useInstallSteps(way);
  return (
    <>
      <TaskRow
        icon={<Smartphone />}
        title='Add Wisp to your Home Screen'
        detail={
          installGuide()?.mayBeShortcut
            ? 'Opens from its own icon'
            : 'Opens from its own icon, without the address bar'
        }
        action={press && {label: 'Add', press}}
        onClose={closing(dismiss)}
      />
      {steps}
    </>
  );
}

export function NeedsCount({count}: {count: number}) {
  return <span className='mr-0.75 text-detail text-ink-quiet tabular-nums'>{count}</span>;
}
