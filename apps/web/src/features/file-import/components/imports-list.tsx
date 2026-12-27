import type {BankImportSummary} from '@wisp/contracts';
import {FileUp} from 'lucide-react';
import {type MouseEvent, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {LoadedListEnd} from '@/components/core/list-end';
import {Mark} from '@/components/core/mark';
import {Row} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import {RowList} from '@/components/core/row-list';
import {ROWS_AT_ONCE} from '@/hooks/use-grown-list';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useKnownSize} from '@/hooks/use-known-size';

import type {useBankImports} from '../api/use-bank-imports';
import {formatImportedDay, importHeadline, possibleDuplicates} from '../utils/import-format';
import {importAccountName, useKnownAccounts} from './use-known-accounts';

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
  const [shown, setShown] = useState(ROWS_AT_ONCE);

  if (failure) return <FailedLoad title="Couldn't load your imports" failure={failure} />;
  if (!imports)
    return (
      <div role='status'>
        <span className='sr-only'>Loading imports</span>
        <RowBones count={size ?? 1} />
      </div>
    );
  if (imports.length === 0)
    return (
      <p className='py-3 font-text text-copy text-pretty text-ink-quiet'>
        No imports yet. Import a statement file from your bank to add its transactions.
      </p>
    );
  return (
    <>
      <RowList>
        {imports.slice(0, shown).map((summary) => (
          <li key={summary.id}>
            <ImportRow summary={summary} onOpen={(event) => onOpen(summary, event)} />
          </li>
        ))}
      </RowList>
      <LoadedListEnd
        shown={shown}
        total={imports.length}
        onMore={() => setShown(shown + ROWS_AT_ONCE)}
      />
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
  ].filter(Boolean);
  return (
    <Row
      look='wrapped'
      leading={<Mark icon={<FileUp />} />}
      title={importHeadline(summary)}
      detail={
        <>
          {details.join(' · ')}
          {summary.rowsDoubtful > 0 && (
            <>
              {' · '}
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
