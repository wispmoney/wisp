import {Link} from '@tanstack/react-router';
import {
  CircleCheck,
  CircleDashed,
  Clock,
  FileUp,
  ListChecks,
  type LucideIcon,
  Smartphone,
  X,
} from 'lucide-react';
import type {ReactNode} from 'react';

import {LoadErrorState} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {useAddData} from '@/features/add-data/use-add-data';
import {dismissWaitingNote} from '@/features/banking/use-waiting-note-dismissed';
import {WAITING_MEANWHILE, formatWaitingTransactions} from '@/features/banking/utils/formatters';
import {LoadingLabel, TileRowsSkeleton} from '@/features/dashboard/components/loading';
import {InstallButton} from '@/features/install/components/install-button';
import {useInstallCardDismissed, useInstallWay} from '@/features/install/use-install';

import type {ToDoRow} from '../utils/to-do-rows';
import {type CardEditing, HomeCard} from './home-card';

type RowView = {icon: LucideIcon; title: string; detail: string; action?: ReactNode};

const VIEWS: {[K in ToDoRow['kind']]: (row: Extract<ToDoRow, {kind: K}>) => RowView} = {
  check: ({count}) => ({
    icon: ListChecks,
    title: `Check ${count.toLocaleString()} ${count === 1 ? 'transaction' : 'transactions'}`,
    detail: 'Choose their categories',
    action: (
      <Button asChild size='sm'>
        <Link to='/transactions' search={{needsAttention: true}}>
          Check
        </Link>
      </Button>
    ),
  }),
  waiting: ({count, until, last}) => ({
    icon: Clock,
    title: formatWaitingTransactions(count, until),
    detail: WAITING_MEANWHILE,
    action: <WaitingActions last={last} />,
  }),
  import: ({name, days}) => ({
    icon: FileUp,
    title: `Import your ${name} statement`,
    detail: `Last imported ${days.toLocaleString()} days ago`,
    action: <ImportAction />,
  }),
  install: () => ({
    icon: Smartphone,
    title: 'Add Wisp to your Home Screen',
    detail: 'Opens from its own icon, without the address bar',
    action: <InstallActions />,
  }),
  setup: ({done, total, next}) => ({
    icon: CircleDashed,
    title: 'Finish setting up',
    detail: `${done} of ${total} done · next: ${next.label.toLowerCase()}`,
    action: next.to && (
      <Button asChild size='sm' variant='outline'>
        <Link to={next.to}>Set</Link>
      </Button>
    ),
  }),
};

export function ToDoCard({
  rows,
  failure,
  editing,
}: {
  rows: ToDoRow[] | undefined;
  failure?: {error: unknown; retry: () => unknown};
  editing?: CardEditing;
}) {
  // With nothing to act on the card stays out of the way, except while customizing.
  if (rows?.length === 0 && !editing) return null;
  return (
    <HomeCard name='To do' editing={editing}>
      <ToDoBody rows={rows} failure={failure} />
    </HomeCard>
  );
}

function ToDoBody({
  rows,
  failure,
}: {
  rows: ToDoRow[] | undefined;
  failure?: {error: unknown; retry: () => unknown};
}) {
  if (!rows && failure) {
    return (
      <LoadErrorState
        size='section'
        title="Couldn't load what needs you"
        error={failure.error}
        onRetry={failure.retry}
      />
    );
  }
  if (!rows) {
    return (
      <div aria-busy='true'>
        {/* Shown with data, the card holds what to check and the setup still left: two rows. */}
        <ul className='-mx-3 grid'>
          <TileRowsSkeleton count={2} />
        </ul>
        <LoadingLabel>Loading what needs you</LoadingLabel>
      </div>
    );
  }
  if (rows.length === 0) {
    return (
      <p className='flex items-center gap-2 text-body-small text-muted-foreground'>
        <CircleCheck aria-hidden='true' className='size-4 text-success' />
        Nothing needs you right now.
      </p>
    );
  }
  return (
    <ul className='-mx-3 grid'>
      {rows.map((row) => (
        <ToDoItem
          key={row.kind === 'import' ? `import-${row.bankAccountId}` : row.kind}
          kind={row.kind}
          view={(VIEWS[row.kind] as (row: ToDoRow) => RowView)(row)}
        />
      ))}
    </ul>
  );
}

function ImportAction() {
  const {openImport} = useAddData();
  return (
    <Button size='sm' onClick={(event) => openImport(event)}>
      Import
    </Button>
  );
}

function WaitingActions({last}: {last: string}) {
  return (
    <span className='flex items-center gap-1'>
      <Button asChild size='sm' variant='outline'>
        <Link to='/transactions' search={{waiting: true}}>
          Show
        </Link>
      </Button>
      <Button
        variant='ghost'
        size='icon'
        aria-label='Close'
        className='-mr-2 size-11'
        onClick={() => dismissWaitingNote(last)}
      >
        <X aria-hidden='true' />
      </Button>
    </span>
  );
}

function InstallActions() {
  const way = useInstallWay();
  const {dismiss} = useInstallCardDismissed();
  return (
    <span className='flex items-center gap-1'>
      <InstallButton way={way} size='sm'>
        Add
      </InstallButton>
      <Button
        variant='ghost'
        size='icon'
        aria-label="Don't show again"
        className='-mr-2 size-11'
        onClick={dismiss}
      >
        <X aria-hidden='true' />
      </Button>
    </span>
  );
}

function ToDoItem({
  kind,
  view: {icon: Icon, title, detail, action},
}: {
  kind: ToDoRow['kind'];
  view: RowView;
}) {
  return (
    <li data-testid={`to-do-${kind}`} className='flex min-h-15 items-center gap-3 px-3 py-2'>
      <span
        aria-hidden='true'
        className='grid size-9 shrink-0 place-items-center rounded-full border border-transaction-tile-border bg-transaction-tile text-transaction-tile-foreground'
      >
        <Icon className='size-4' />
      </span>
      <span className='flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1'>
        <span className='min-w-0 flex-[1_1_10rem]'>
          <span className='block text-body font-medium' data-testid='to-do-title'>
            {title}
          </span>
          <span className='block text-body-small text-muted-foreground' data-testid='to-do-detail'>
            {detail}
          </span>
        </span>
        {action && <span className='ml-auto shrink-0'>{action}</span>}
      </span>
    </li>
  );
}
