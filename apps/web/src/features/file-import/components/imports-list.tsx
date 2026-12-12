import type {BankImportSummary} from '@wisp/contracts';
import {FileUp} from 'lucide-react';
import type {MouseEvent} from 'react';

import {LoadErrorState} from '@/components/shared/state-message';
import {Bone, TextBone} from '@/features/dashboard/components/loading';
import {ListBones} from '@/features/settings/components/list-bones';
import {useKnownSize} from '@/hooks/use-known-size';
import {cn} from '@/utils/cn';

import type {useBankImports} from '../api/use-bank-imports';
import {formatImportedDay, importHeadline, possibleDuplicates} from '../utils/import-format';
import {IMPORT_TILE} from '../utils/import-tile';
import {importAccountName, useKnownAccounts} from './use-known-accounts';

const ROW = 'grid min-h-15 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 px-4 py-2';

const NO_IMPORTS =
  'No imports yet. Import a statement file from your bank to add its transactions.';

/** Every import, newest first. Opening one shows its summary, where it can be undone. */
export function ImportsList({
  query,
  onOpen,
}: {
  query: ReturnType<typeof useBankImports>;
  /** `event` is the click, whose button focus returns to. */
  onOpen: (summary: BankImportSummary, event: MouseEvent<HTMLElement>) => void;
}) {
  const {data: imports, error, isError, isFetching, refetch} = query;

  const size = useKnownSize('imports', imports?.length);

  if (!imports) {
    if (isFetching)
      return (
        <ListBones
          label='Loading imports'
          size={size}
          empty={NO_IMPORTS}
          row={<ImportRowSkeleton />}
        />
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
    return <p className='py-3 text-body-small text-muted-foreground'>{NO_IMPORTS}</p>;

  return (
    <ul data-testid='bank-imports-list'>
      {imports.map((summary) => (
        <li key={summary.id} className='border-b border-border/60'>
          <ImportRow
            summary={summary}
            className='px-0'
            onOpen={(event) => onOpen(summary, event)}
          />
        </li>
      ))}
    </ul>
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
    <div className='border-b border-border/60'>
      <div className={cn(ROW, 'px-0')}>
        <Bone className='size-9 rounded-full' />
        <span className='min-w-0'>
          <span className='block text-body'>
            <TextBone className='w-[9em]' />
          </span>
          <span className='block text-body-small'>
            <TextBone className='w-[14em]' />
          </span>
        </span>
      </div>
    </div>
  );
}
