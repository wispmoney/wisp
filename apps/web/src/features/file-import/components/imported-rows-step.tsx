import type {BankImportSummary} from '@wisp/contracts';
import {ReceiptText} from 'lucide-react';
import {useState} from 'react';

import {Button, TextLink} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {ListEnd} from '@/components/core/list-end';
import {PreviewRowBones} from '@/components/core/preview-row';
import {StateBlock} from '@/components/core/state-block';
import {loadFailureText} from '@/components/shared/load-failure';
import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {useAnsweredText} from '@/hooks/use-answered-text';
import {useDebouncedValue} from '@/hooks/use-debounced-value';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {withoutIbans} from '@/utils/account-numbers';
import {formatCount} from '@/utils/count';
import {countLabel} from '@/utils/count-label';

import {useImportedTransactions} from '../api/use-imported-transactions';
import {IMPORTED_ROWS_TITLE} from '../utils/import-format';
import type {RowsView} from '../utils/import-step';
import {PaymentPreview} from './preview-rows';
import {RowsPage} from './rows-page';
import {importAccountName, useKnownAccounts} from './use-known-accounts';

const FIRST_BONES = 16;

export function ImportedRowsStep({
  summary,
  view,
  onView,
  doneWords,
  onClose,
}: {
  summary: BankImportSummary;
  view: RowsView;
  onView: (changes: Partial<RowsView>) => void;
  doneWords: string;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState(view.typed);
  const settled = useDebouncedValue(typed.trim());
  const search = typed.trim() === '' ? '' : settled;
  const all = useImportedTransactions(summary.id, '');
  const pages = useImportedTransactions(summary.id, search);
  const {known} = useKnownAccounts();
  const names = new Map(
    summary.accounts.map((account) => [account.id, importAccountName(account, known)]),
  );
  const rows = [
    ...new Map(
      (pages.data?.pages ?? []).flatMap(({transactions}) =>
        transactions.map((transaction) => [transaction.id, transaction]),
      ),
    ).values(),
  ];
  const total = all.data?.pages[0]?.total;
  const found = pages.data?.pages[0]?.total;
  const text = useAnsweredText(search, pages);
  const isUnanswered = pages.isPlaceholderData && found === total;
  const failure = useHeldFailure(pages, {scope: search});
  const isEmptied = total === 0;
  const instead = () => {
    if (failure) return <FailedLoad title="Couldn't load these transactions" failure={failure} />;
    if (!pages.data)
      return (
        <div role='status' aria-label='Loading transactions'>
          <PreviewRowBones count={Math.min(FIRST_BONES, summary.rowsAdded)} />
        </div>
      );
    if (isEmptied)
      return (
        <StateBlock
          size='section'
          titleAs='h2'
          icon={<ReceiptText />}
          title='No transactions left in this import'
          detail={`It added ${countLabel(summary.rowsAdded, 'transaction')}. Look in Transactions for any that are still in Wisp.`}
          action={<TextLink to='/transactions'>Open Transactions</TextLink>}
        />
      );
    return undefined;
  };
  return (
    <RowsPage
      title={IMPORTED_ROWS_TITLE}
      description={
        total !== undefined &&
        !isEmptied &&
        total < summary.rowsAdded &&
        `${formatCount(total)} of ${formatCount(summary.rowsAdded)} are still in this import.`
      }
      total={total ?? summary.rowsAdded}
      found={
        search === '' || failure || isUnanswered || found === undefined
          ? null
          : {count: found, text}
      }
      view={view}
      typed={typed}
      onType={(next) => {
        onView({typed: next});
        setTyped(next);
      }}
      instead={instead()}
      hidesSearch={isEmptied}
      end={
        <ListEnd
          pages={pages}
          loaded={rows.length}
          noun='transactions'
          bones={<PreviewRowBones count={2} />}
          failure={
            pages.isFetchNextPageError
              ? loadFailureText("Couldn't load more transactions", pages.error)
              : null
          }
        />
      }
      foot={<Button onClick={onClose}>{doneWords}</Button>}
    >
      {rows.map((row) => (
        <li key={row.id}>
          <PaymentPreview
            payment={row}
            title={withoutIbans(row.displayDescription)}
            detail={[
              formatBankTransactionCompactDate(row.date),
              names.size > 1 && names.get(row.bankAccountId),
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
