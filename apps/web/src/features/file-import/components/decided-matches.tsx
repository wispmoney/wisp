import type {BankImportDecidedRow} from '@wisp/contracts';

import {FailedLoad} from '@/components/core/failed-load';
import {Fold} from '@/components/core/fold';
import {LoadedListEnd} from '@/components/core/list-end';
import {RowLine} from '@/components/core/row';
import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {useOwnGrownList} from '@/hooks/use-grown-list';
import {useHeldFailure} from '@/hooks/use-held-failure';

import type {useBankImportDecidedRows} from '../api/use-bank-import-doubtful-rows';
import {amountOf, decidedWords, fileRowDate, fileRowName} from '../utils/duplicate-answers';
import {formatCount} from '../utils/import-format';

type Read = ReturnType<typeof useBankImportDecidedRows>;

type Matches = {importId: string; read: Read};

export function DecidedMatches({keepsRoom, ...matches}: Matches & {keepsRoom: boolean}) {
  if (!keepsRoom) return <MatchesFold {...matches} />;
  return (
    <div className='min-h-fold'>
      <MatchesFold {...matches} />
    </div>
  );
}

function MatchesFold({importId, read}: Matches) {
  const failure = useHeldFailure(read);
  if (failure)
    return <FailedLoad size='line' title="Couldn't load your matches" failure={failure} />;
  if (!read.data?.length) return null;
  return (
    <Fold name='matches' title='Your matches' value={formatCount(read.data.length)}>
      <MatchList importId={importId} rows={read.data} />
    </Fold>
  );
}

function MatchList({importId, rows}: {importId: string; rows: readonly BankImportDecidedRow[]}) {
  const {count: shown, showMore} = useOwnGrownList(`matches ${importId}`);
  return (
    <>
      <ul aria-label='Your matches' className='divide-y divide-rule font-text'>
        {rows.slice(0, shown).map((decided) => (
          <li key={decided.id}>
            <RowLine
              look='wrapped'
              title={fileRowName(decided.row)}
              detail={`${formatBankTransactionCompactDate(fileRowDate(decided.row))} · ${decidedWords(decided)}`}
              value={amountOf(decided.row)}
            />
          </li>
        ))}
      </ul>
      <LoadedListEnd shown={shown} total={rows.length} onMore={showMore} />
    </>
  );
}
