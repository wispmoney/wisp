import type {BankImportDecidedRow} from '@wisp/contracts';
import {useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {Fold} from '@/components/core/fold';
import {LoadedListEnd} from '@/components/core/list-end';
import {RowLine} from '@/components/core/row';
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

type Read = ReturnType<typeof useBankImportDecidedRows>;

export function DecidedMatches({read, keepsRoom}: {read: Read; keepsRoom: boolean}) {
  if (!keepsRoom) return <MatchesFold read={read} />;
  return (
    <div className='min-h-fold'>
      <MatchesFold read={read} />
    </div>
  );
}

function MatchesFold({read}: {read: Read}) {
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
          <li key={decided.id}>
            <RowLine
              look='wrapped'
              title={fileRowName(decided.row)}
              detail={`${dayWords(fileRowDate(decided.row))} · ${decidedWords(decided)}`}
              value={amountOf(decided.row)}
            />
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
