import type {BankImportSummary} from '@wisp/contracts';
import {FileUp} from 'lucide-react';
import type {MouseEvent} from 'react';

import {EmptyText} from '@/components/core/empty-text';
import {FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {LoadedListEnd} from '@/components/core/list-end';
import {Mark} from '@/components/core/mark';
import {Row} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import {RowList} from '@/components/core/row-list';
import {LoadingLabel} from '@/components/shared/loading';
import {useGrownList} from '@/hooks/use-grown-list';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useKnownSize} from '@/hooks/use-known-size';
import {DOT, dotted} from '@/utils/dotted';

import type {useBankImports} from '../api/use-bank-imports';
import {formatImportedDay, importHeadline, possibleDuplicates} from '../utils/import-format';
import {importAccountName, useKnownAccounts} from './use-known-accounts';

export const IMPORTS_FAILED = "Couldn't load your imports";

export const NoImports = () => (
  <EmptyText title='No imports yet' detail='Add a statement from your bank.' />
);

export function ImportsList({
  query,
  onOpen,
}: {
  query: ReturnType<typeof useBankImports>;
  onOpen: (summary: BankImportSummary, event: MouseEvent<HTMLElement>) => void;
}) {
  const {data: imports} = query;
  const failure = useHeldFailure(query);
  const size = useKnownSize('imports', imports?.length);
  const {count: shown, showMore} = useGrownList('imports');

  const bones = <RowBones count={Math.min(size ?? 1, shown)} />;
  if (failure)
    return (
      <HoldRoom room={[bones]}>
        <FailedLoad size='line' title={IMPORTS_FAILED} failure={failure} />
      </HoldRoom>
    );
  if (!imports)
    return (
      <div role='status'>
        <LoadingLabel>Loading imports</LoadingLabel>
        {bones}
      </div>
    );
  if (imports.length === 0) return <NoImports />;
  return (
    <>
      <RowList>
        {imports.slice(0, shown).map((summary) => (
          <li key={summary.id}>
            <ImportRow summary={summary} onOpen={(event) => onOpen(summary, event)} />
          </li>
        ))}
      </RowList>
      <LoadedListEnd shown={shown} total={imports.length} onMore={showMore} />
    </>
  );
}

export function ImportRow({
  summary,
  except,
  onOpen,
}: {
  summary: BankImportSummary;
  except?: string;
  onOpen: (event: MouseEvent<HTMLElement>) => void;
}) {
  const {known} = useKnownAccounts();
  const others = summary.accounts
    .filter(({id}) => id !== except)
    .map((account) => importAccountName(account, known))
    .join(', ');
  const details = [
    formatImportedDay(summary.createdAt),
    others && (except ? `also ${others}` : others),
  ];
  return (
    <Row
      look='wrapped'
      leading={<Mark icon={<FileUp />} />}
      title={importHeadline(summary)}
      detail={
        <>
          {dotted(details)}
          {summary.rowsDoubtful > 0 && (
            <>
              {DOT}
              <span className='whitespace-nowrap text-attention'>
                {possibleDuplicates(summary.rowsDoubtful)}
              </span>
            </>
          )}
        </>
      }
      onClick={onOpen}
    />
  );
}
