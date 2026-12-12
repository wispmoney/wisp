import type {BankImportSummary} from '@wisp/contracts';
import {FileUp} from 'lucide-react';
import {type MouseEvent, useState} from 'react';

import {LoadErrorState} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {Bone, TextBone} from '@/features/dashboard/components/loading';
import {cn} from '@/utils/cn';

import type {useBankImports} from '../api/use-bank-imports';
import {formatImportedDay, importHeadline, possibleDuplicates} from '../utils/import-format';
import {IMPORT_TILE} from '../utils/import-tile';
import {importAccountName, useKnownAccounts} from './use-known-accounts';

const SHOWN = 5;
const ROW = 'grid min-h-15 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 px-4 py-2';

/** Every import, newest first: five, then Show all. Opening one shows its summary, where it can be undone. */
export function ImportsList({
  query,
  onOpen,
}: {
  query: ReturnType<typeof useBankImports>;
  /** `event` is the click, whose button focus returns to. */
  onOpen: (summary: BankImportSummary, event: MouseEvent<HTMLElement>) => void;
}) {
  const {data: imports, error, isError, isFetching, refetch} = query;
  const [showAll, setShowAll] = useState(false);

  if (!imports) {
    if (isFetching)
      return (
        <ul role='status' aria-label='Loading imports'>
          <ImportRowSkeleton />
          <ImportRowSkeleton />
        </ul>
      );
    if (!isError) return null;
    return (
      <LoadErrorState
        size='section'
        title="Couldn't load your imports"
        error={error}
        onRetry={refetch}
      />
    );
  }
  if (imports.length === 0)
    return (
      <p className='py-3 text-body-small text-muted-foreground'>
        No imports yet. Import a statement file from your bank to add its transactions.
      </p>
    );
  const shown = showAll ? imports : imports.slice(0, SHOWN);

  return (
    <>
      <ul data-testid='bank-imports-list'>
        {shown.map((summary) => (
          <li key={summary.id} className='border-b border-border/60'>
            <ImportRow
              summary={summary}
              className='px-0'
              onOpen={(event) => onOpen(summary, event)}
            />
          </li>
        ))}
      </ul>
      {!showAll && imports.length > SHOWN && (
        <Button variant='row' className='border-t-0 px-0' onClick={() => setShowAll(true)}>
          Show all {imports.length.toLocaleString()}
        </Button>
      )}
    </>
  );
}

/**
 * One import in the transaction row's shape: what it added, then when, the accounts it went to and anything to look at.
 * Under an account (`except`), the line names only the other accounts it also went to.
 */
export function ImportRow({
  summary,
  except,
  className,
  onOpen,
}: {
  summary: BankImportSummary;
  except?: string;
  className?: string;
  onOpen: (event: MouseEvent<HTMLElement>) => void;
}) {
  const known = useKnownAccounts();
  const others = summary.accounts
    .filter(({id}) => id !== except)
    .map((account) => importAccountName(account, known))
    .join(', ');
  const details = [
    formatImportedDay(summary.createdAt),
    others && (except ? `also ${others}` : others),
  ].filter(Boolean);

  return (
    <button
      type='button'
      onClick={onOpen}
      data-testid='bank-import-row'
      className={cn(
        ROW,
        'w-full text-left hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
        className,
      )}
    >
      <span aria-hidden='true' className={IMPORT_TILE}>
        <FileUp strokeWidth={2} />
      </span>
      <span className='min-w-0'>
        <span className='block truncate text-body'>{importHeadline(summary)}</span>
        <span className='block truncate text-body-small text-muted-foreground'>
          {details.join(' · ')}
          {summary.rowsDoubtful > 0 && (
            <>
              {' · '}
              <span className='text-warning'>{possibleDuplicates(summary.rowsDoubtful)}</span>
            </>
          )}
        </span>
      </span>
    </button>
  );
}

function ImportRowSkeleton() {
  return (
    <li aria-hidden='true' className={cn(ROW, 'border-b border-border/60 px-0')}>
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
