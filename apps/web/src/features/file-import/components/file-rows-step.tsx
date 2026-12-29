import type {BankImportPreviewOutcome} from '@wisp/contracts';
import {useDeferredValue, useMemo, useState} from 'react';

import {LoadedListEnd} from '@/components/core/list-end';
import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {ROWS_AT_ONCE} from '@/hooks/use-grown-list';
import {withoutIbans} from '@/utils/account-numbers';
import {withoutAccountNumbers} from '@/utils/account-numbers';

import {rowSearch, searchableRows} from '../utils/file-row-search';
import {namesIn} from '../utils/found-accounts';
import {fileRowsTitle} from '../utils/import-format';
import type {ImportStep, RowsView} from '../utils/import-step';
import {FileWords} from './file-words';
import {ImportButton} from './import-button';
import {PaymentPreview} from './preview-rows';
import {RowsPage} from './rows-page';

const OUTCOME_WORDS = {
  add: null,
  already_present: 'Already in Wisp',
  doubtful: 'Possible duplicate',
  not_in_bank: 'Not sent by your bank',
} as const satisfies Record<BankImportPreviewOutcome, string | null>;

export function FileRowsStep({
  step,
  isImporting,
  view,
  onView,
  onImport,
}: {
  step: Extract<ImportStep, {kind: 'found'}>;
  isImporting: boolean;
  view: RowsView;
  onView: (changes: Partial<RowsView>) => void;
  onImport: (names: readonly string[]) => void;
}) {
  const {files} = step;
  const {rows, accounts} = step.preview;
  const names = useMemo(
    () => namesIn({names: step.names, preview: step.preview}),
    [step.names, step.preview],
  );
  const [typed, setTyped] = useState(view.typed);
  const [count, setCount] = useState(view.count);
  const search = useDeferredValue(typed.trim());
  const isSearching = search !== '';
  const searchable = useMemo(
    () => (isSearching ? searchableRows(rows, names) : []),
    [isSearching, names, rows],
  );
  const found = useMemo(() => {
    if (!isSearching) return rows;
    const matches = rowSearch(search);
    return rows.filter((_, index) => matches(searchable[index]));
  }, [isSearching, rows, search, searchable]);
  const show = (next: number) => {
    onView({count: next});
    setCount(next);
  };
  const type = (next: string) => {
    onView({typed: next, count: ROWS_AT_ONCE});
    setTyped(next);
    setCount(ROWS_AT_ONCE);
  };
  return (
    <RowsPage
      title={fileRowsTitle(files)}
      description={<FileWords files={files} />}
      total={rows.length}
      found={isSearching ? {count: found.length, text: search} : null}
      view={view}
      typed={typed}
      onType={type}
      end={
        <LoadedListEnd
          shown={count}
          total={found.length}
          onMore={() => show(count + ROWS_AT_ONCE)}
        />
      }
      foot={<ImportButton step={step} isImporting={isImporting} onImport={() => onImport(names)} />}
    >
      {found.slice(0, count).map((row, index) => (
        <li key={index}>
          <PaymentPreview
            title={withoutIbans(row.name)}
            detail={[
              formatBankTransactionCompactDate(row.date),
              accounts.length > 1 && withoutAccountNumbers(names[row.account] ?? ''),
              OUTCOME_WORDS[row.outcome],
            ]
              .filter(Boolean)
              .join(' · ')}
            amount={row.amount}
            currency={row.currency}
          />
        </li>
      ))}
    </RowsPage>
  );
}
