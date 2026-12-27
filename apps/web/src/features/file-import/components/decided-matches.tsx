import type {BankImportDecidedRow} from '@wisp/contracts';
import {useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {Fold} from '@/components/core/fold';
import {LoadedListEnd} from '@/components/core/list-end';
import {ROWS_AT_ONCE} from '@/hooks/use-grown-list';
import {useHeldFailure} from '@/hooks/use-held-failure';

import type {useBankImportDecidedRows} from '../api/use-bank-import-doubtful-rows';
import {
  amountOf,
  dayWords,
  decidedWords,
  fileRowDate,
  fileRowName,
} from '../utils/duplicate-answers';
import {formatCount} from '../utils/import-format';

export type Matches = Pick<ReturnType<typeof useBankImportDecidedRows>, 'read' | 'isLate'>;

export function DecidedMatches({read, isLate}: Matches) {
  if (!isLate) return <MatchesFold read={read} />;
  return (
    <div className='min-h-fold'>
      <MatchesFold read={read} />
    </div>
  );
}

function MatchesFold({read}: Pick<Matches, 'read'>) {
  const failure = useHeldFailure(read);
  if (failure)
    return <FailedLoad size='line' title="Couldn't load your matches" failure={failure} />;
  if (!read.data?.length) return null;
  return (
    <Fold name='matches' title='Your matches' value={formatCount(read.data.length)}>
      <MatchList rows={read.data} />
    </Fold>
  );
}

function MatchList({rows}: {rows: readonly BankImportDecidedRow[]}) {
  const [shown, setShown] = useState(ROWS_AT_ONCE);
  return (
    <>
      <ul aria-label='Your matches' className='divide-y divide-rule font-text'>
        {rows.slice(0, shown).map((decided) => (
          <li key={decided.id} className='py-3'>
            <span className='flex flex-wrap items-baseline justify-between gap-x-4'>
              <span className='min-w-0 text-row wrap-anywhere text-ink'>
                {fileRowName(decided.row)}
              </span>
              <span className='text-amount whitespace-nowrap text-ink tabular-nums'>
                {amountOf(decided.row)}
              </span>
            </span>
            <span className='mt-0.75 block text-detail text-pretty wrap-anywhere text-ink-quiet'>
              {`${dayWords(fileRowDate(decided.row))} · ${decidedWords(decided)}`}
            </span>
          </li>
        ))}
      </ul>
      <LoadedListEnd
        shown={shown}
        total={rows.length}
        onMore={() => setShown(shown + ROWS_AT_ONCE)}
      />
    </>
  );
}
