import {Link} from '@tanstack/react-router';
import type {BankConnection} from '@wisp/contracts';
import {
  Bell,
  CircleAlert,
  Clock,
  FileUp,
  ListChecks,
  type LucideIcon,
  Smartphone,
  X,
} from 'lucide-react';
import {type ReactNode, useLayoutEffect, useRef} from 'react';

import {PageSection, SectionRows} from '@/components/shared/page-section';
import {LoadErrorState} from '@/components/shared/state-message';
import {TextAction} from '@/components/shared/text-action';
import {Button} from '@/components/ui/button';
import {useConnectBank} from '@/features/accounts/api/use-connect-bank';
import {useAddData} from '@/features/add-data/use-add-data';
import {dismissWaitingNote} from '@/features/banking/use-waiting-note-dismissed';
import {WAITING_MEANWHILE, formatWaitingTransactions} from '@/features/banking/utils/formatters';
import {InstallButton} from '@/features/install/components/install-button';
import {useInstallCardDismissed, useInstallWay} from '@/features/install/use-install';
import {countLabel} from '@/features/merchants/utils/merchant-format';
import {cn} from '@/utils/cn';

import type {Need} from '../utils/needs';
import {rememberSectionCounts} from '../utils/section-counts';
import type {Failure} from './month-band';

type RowView = {
  icon: LucideIcon;
  urgent?: boolean;
  title: string;
  detail: string;
  action: ReactNode;
  /** The action is a filled button. */
  filled?: boolean;
  onClose?: () => void;
};

/** What the owner can act on now, most pressing first. */
export function NeedsYou({
  needs,
  remindersFailure,
}: {
  needs: Need[];
  remindersFailure: Failure | undefined;
}) {
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    rememberSectionCounts({
      needs: needs.length,
      needsHeight: Math.round(list.current?.offsetHeight ?? 0),
    });
  }, [needs]);
  if (needs.length === 0 && !remindersFailure) return null;
  return (
    <PageSection title='Needs you' aside={needs.length || undefined}>
      <SectionRows ref={list}>
        {needs.map((need) => (
          <NeedRow key={'id' in need ? need.id : need.kind} need={need} />
        ))}
      </SectionRows>
      {remindersFailure && (
        <LoadErrorState
          size='section'
          className='pt-2'
          title="Couldn't check for new statements"
          error={remindersFailure.error}
          onRetry={remindersFailure.retry}
        />
      )}
    </PageSection>
  );
}

function NeedRow({need}: {need: Need}) {
  switch (need.kind) {
    case 'reconnect':
      return (
        <Row
          kind={need.kind}
          icon={CircleAlert}
          urgent
          title={`Reconnect ${need.connection.aspspName}`}
          detail='Its access ended, so it no longer syncs'
          action={<Reconnect connection={need.connection} />}
          filled
        />
      );
    case 'ending':
      return (
        <Row
          kind={need.kind}
          icon={CircleAlert}
          urgent
          title={`Reconnect ${need.connection.aspspName}`}
          detail={`Its access ends ${need.ends}`}
          action={<Reconnect connection={need.connection} />}
          filled
        />
      );
    case 'import':
      return (
        <Row
          kind={need.kind}
          icon={FileUp}
          urgent
          title={`Import your ${need.name} statement`}
          detail={`Last imported ${need.days.toLocaleString()} days ago`}
          action={<Import />}
          filled
        />
      );
    case 'uncategorized':
      return (
        <Row
          kind={need.kind}
          icon={ListChecks}
          title={countLabel(need.count, 'uncategorized transaction')}
          detail='Choose their categories'
          action={
            <TextAction asChild>
              <Link to='/transactions' search={{uncategorized: true}}>
                Categorize
              </Link>
            </TextAction>
          }
        />
      );
    case 'waiting':
      return (
        <Row
          kind={need.kind}
          icon={Clock}
          title={formatWaitingTransactions(need.count, need.until)}
          detail={WAITING_MEANWHILE}
          action={
            <TextAction asChild>
              <Link to='/transactions' search={{waiting: true}}>
                Show
              </Link>
            </TextAction>
          }
          onClose={() => dismissWaitingNote(need.last)}
        />
      );
    case 'reminder':
      return (
        <Row
          kind={need.kind}
          icon={Bell}
          title='Set an import reminder'
          detail='Get an email when a new statement is due'
          action={
            <TextAction asChild atEnd>
              <Link to='/settings/notifications'>Set</Link>
            </TextAction>
          }
        />
      );
    case 'install':
      return <InstallRow />;
  }
}

function Reconnect({connection}: {connection: BankConnection}) {
  const {reconnect, isStarting} = useConnectBank();
  return (
    <Button
      variant='tonal'
      size='sm'
      disabled={isStarting}
      onClick={() => void reconnect(connection)}
    >
      {isStarting ? 'Starting…' : 'Reconnect'}
    </Button>
  );
}

function Import() {
  const {openImport} = useAddData();
  return (
    <Button variant='tonal' size='sm' onClick={(event) => openImport(event)}>
      Import
    </Button>
  );
}

function InstallRow() {
  const way = useInstallWay();
  const {dismiss} = useInstallCardDismissed();
  return (
    <Row
      kind='install'
      icon={Smartphone}
      title='Add Wisp to your Home Screen'
      detail='Opens from its own icon, without the address bar'
      action={<InstallButton way={way} trigger={<TextAction>Add</TextAction>} />}
      onClose={dismiss}
    />
  );
}

function Row({
  kind,
  icon: Icon,
  urgent = false,
  title,
  detail,
  action,
  filled = false,
  onClose,
}: RowView & {kind: Need['kind']}) {
  return (
    <li data-testid={`need-${kind}`} className='flex min-h-15 items-center gap-3 py-2'>
      <span
        aria-hidden='true'
        className={cn(
          'grid size-9 shrink-0 place-items-center rounded-full',
          urgent ? 'bg-warning-muted text-warning' : 'bg-muted text-muted-foreground',
        )}
      >
        <Icon className='size-4' />
      </span>
      <span className='flex min-w-0 flex-1 flex-wrap items-center gap-x-3'>
        <span className='min-w-0 flex-[1_1_9rem] break-words'>
          <span data-testid='need-title' className='block text-body'>
            {title}
          </span>
          <span data-testid='need-detail' className='block text-body-small text-muted-foreground'>
            {detail}
          </span>
        </span>
        <span
          // A text action's and the ×'s own padding meets the edge; a filled button's side does.
          className={cn('ml-auto flex items-center', !filled && '-mr-2')}
        >
          {action}
          {onClose && (
            <Button variant='ghost' size='icon' aria-label='Close' onClick={onClose}>
              <X aria-hidden='true' />
            </Button>
          )}
        </span>
      </span>
    </li>
  );
}
