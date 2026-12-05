import type {BankImportSummary} from '@wisp/contracts';
import {ChevronRight, FileUp} from 'lucide-react';
import {type MouseEvent, type ReactNode, useState} from 'react';

import {LoadErrorState} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {Card} from '@/components/ui/card';
import {Bone, TextBone} from '@/features/dashboard/components/loading';

import type {useBankImports} from '../api/use-bank-imports';
import {formatImportedDay, importHeadline, needALook} from '../utils/import-format';
import {IMPORT_TILE} from '../utils/import-tile';
import {importAccountName, useKnownAccounts} from './use-known-accounts';

/** How many imports show before Show all: more where the list is the whole view. */
const SHOWN = {page: 20, section: 10} as const;
/** The settings-list row: 16px each side, so the always-visible action keeps its 16px too. */
const ROW =
  'grid min-h-15 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2 max-sm:grid-cols-[auto_minmax(0,1fr)]';

export function ImportsList({
  query,
  onOpen,
  accountId,
  title = 'Imports',
  size = 'section',
  empty = null,
}: {
  query: ReturnType<typeof useBankImports>;
  /** `event` is the click, whose button focus returns to. */
  onOpen: (summary: BankImportSummary, event: MouseEvent<HTMLElement>) => void;
  accountId?: string;
  title?: string;
  /** `page` when the list is all its view shows: a failure then takes the page's own error card. */
  size?: 'page' | 'section';
  /** Shown in place of the list when there are no imports. */
  empty?: ReactNode;
}) {
  const {data: all, error, isError, isFetching, refetch} = query;
  const [showAll, setShowAll] = useState(false);
  const imports =
    accountId && all
      ? all.filter((summary) => summary.accounts.some(({id}) => id === accountId))
      : all;

  if (!imports) {
    // Import is on but the list failed: the cards above stay; this section says so and retries.
    if (!isError && !isFetching) return null;
    const loading = (
      <ul role='status' aria-label='Loading imports' className='divide-y'>
        <ImportRowSkeleton />
        <ImportRowSkeleton />
      </ul>
    );
    // As the whole view, it loads and fails like other pages: no title until there is a list to name.
    if (size === 'page')
      return isFetching ? (
        <Card className='overflow-hidden p-0'>{loading}</Card>
      ) : (
        <LoadErrorState title="Couldn't load your imports" error={error} onRetry={refetch} />
      );
    return (
      <ImportsSection title={title}>
        {isFetching ? (
          loading
        ) : (
          <LoadErrorState
            size='section'
            className='px-4 pb-4'
            title="Couldn't load your imports"
            error={error}
            onRetry={refetch}
          />
        )}
      </ImportsSection>
    );
  }
  if (imports.length === 0) return empty;
  const shown = showAll ? imports : imports.slice(0, SHOWN[size]);

  return (
    <ImportsSection title={title}>
      <ul className='divide-y' data-testid='bank-imports-list'>
        {shown.map((summary) => (
          <ImportRow
            key={summary.id}
            summary={summary}
            onOpen={(event) => onOpen(summary, event)}
          />
        ))}
      </ul>
      {!showAll && imports.length > SHOWN[size] && (
        <Button
          variant='ghost'
          className='h-11 w-full rounded-none border-t text-muted-foreground'
          onClick={() => setShowAll(true)}
        >
          Show all
        </Button>
      )}
    </ImportsSection>
  );
}

function ImportsSection({title, children}: {title: string; children: React.ReactNode}) {
  return (
    <Card
      role='region'
      aria-labelledby='bank-imports-heading'
      className='grid grid-cols-1 overflow-hidden p-0'
    >
      <h2 id='bank-imports-heading' className='px-4 pt-4 pb-2 text-card-title'>
        {title}
      </h2>
      {children}
    </Card>
  );
}

function ImportRow({
  summary,
  onOpen,
}: {
  summary: BankImportSummary;
  onOpen: (event: MouseEvent<HTMLElement>) => void;
}) {
  const known = useKnownAccounts();
  const details = [
    formatImportedDay(summary.createdAt),
    summary.accounts.map((account) => importAccountName(account, known)).join(', '),
  ].filter(Boolean);

  return (
    <li className='relative hover:wash-hover' data-testid='bank-import-row'>
      <div className={ROW}>
        <span aria-hidden='true' className={IMPORT_TILE}>
          <FileUp strokeWidth={2} />
        </span>
        <span className='min-w-0'>
          <button
            type='button'
            onClick={onOpen}
            className='block w-full truncate text-left text-body after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring'
          >
            {importHeadline(summary)}
          </button>
          <span className='block truncate text-body-small text-muted-foreground'>
            {details.join(' · ')}
            {summary.rowsDoubtful > 0 && (
              <>
                {' · '}
                <span className='text-warning'>{needALook(summary.rowsDoubtful)}</span>
              </>
            )}
          </span>
        </span>
        <ChevronRight aria-hidden='true' className='size-4 text-faint max-sm:hidden' />
      </div>
    </li>
  );
}

function ImportRowSkeleton() {
  return (
    <li aria-hidden='true' className={ROW}>
      <Bone className='size-9 rounded-full' />
      <span className='min-w-0'>
        <span className='block text-body'>
          <TextBone className='w-[9em]' />
        </span>
        <span className='block text-body-small'>
          <TextBone className='w-[14em]' />
        </span>
      </span>
    </li>
  );
}
