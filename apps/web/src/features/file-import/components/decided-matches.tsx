import type {BankImportDecidedRow} from '@wisp/contracts';

import {FailedLineRoom, FailedLoad} from '@/components/core/failed-load';
import {Fold} from '@/components/core/fold';
import {HoldRoom} from '@/components/core/hold-room';
import {LoadedListEnd} from '@/components/core/list-end';
import {RowLine} from '@/components/core/row';
import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {useGrownList} from '@/hooks/use-grown-list';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {formatCount} from '@/utils/count';
import {dotted} from '@/utils/dotted';

import type {useBankImportDecidedRows} from '../api/use-bank-import-doubtful-rows';
import {amountOf, decidedWords, fileRowDate, fileRowName} from '../utils/duplicate-answers';

const LOAD_FAILED = "Couldn't load your matches";

type Read = ReturnType<typeof useBankImportDecidedRows>;

type Matches = {importId: string; read: Read};

export function DecidedMatches({keepsRoom, ...matches}: Matches & {keepsRoom: boolean}) {
  if (!keepsRoom) return <MatchesFold {...matches} />;
  return (
    <HoldRoom
      room={[
        <div key='fold' className='min-h-fold' />,
        <div key='failure' className='py-3.5'>
          <FailedLineRoom title={LOAD_FAILED} />
        </div>,
      ]}
    >
      <MatchesFold {...matches} />
    </HoldRoom>
  );
}

function MatchesFold({importId, read}: Matches) {
  const failure = useHeldFailure(read);
  if (failure) return <FailedLoad size='line' title={LOAD_FAILED} failure={failure} />;
  if (!read.data?.length) return null;
  return (
    <Fold name='matches' title='Your matches' value={formatCount(read.data.length)}>
      <MatchList importId={importId} rows={read.data} />
    </Fold>
  );
}

function MatchList({importId, rows}: {importId: string; rows: readonly BankImportDecidedRow[]}) {
  const {count: shown, showMore} = useGrownList(`matches ${importId}`);
  return (
    <>
      <ul aria-label='Your matches' className='divide-y divide-rule font-text'>
        {rows.slice(0, shown).map((decided) => (
          <li key={decided.id}>
            <RowLine
              look='wrapped'
              title={fileRowName(decided.row)}
              detail={dotted([
                formatBankTransactionCompactDate(fileRowDate(decided.row)),
                decidedWords(decided),
              ])}
              value={amountOf(decided.row)}
            />
          </li>
        ))}
      </ul>
      <LoadedListEnd shown={shown} total={rows.length} onMore={showMore} />
    </>
  );
}
