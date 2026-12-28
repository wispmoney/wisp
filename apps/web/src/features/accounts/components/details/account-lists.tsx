import type {BankAccount, BankImportSummary, BankTransaction} from '@wisp/contracts';
import {type MouseEvent, useState} from 'react';

import {Button, TextLink} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {FigureRoom} from '@/components/core/figure';
import {PropertyGroup} from '@/components/core/property-row';
import {RowLink} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import {useListedAmounts} from '@/features/banking/api/use-listed-amounts';
import {PaymentMark} from '@/features/banking/components/merchant-mark';
import {drawTransaction} from '@/features/banking/components/transaction-drawing';
import {shortDate} from '@/features/banking/utils/account-freshness';
import {ImportRow} from '@/features/file-import/components/imports-list';
import {useKnownCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {useHeldFailure} from '@/hooks/use-held-failure';

import {RECENT_TRANSACTIONS, type useAccountTransactions} from '../../api/use-account-transactions';

const IMPORTS_SHOWN = 5;

const Nothing = ({children}: {children: string}) => (
  <p className='py-2 text-copy text-ink-quiet'>{children}</p>
);

export function RecentTransactions({
  account,
  query,
}: {
  account: BankAccount;
  query: ReturnType<typeof useAccountTransactions>;
}) {
  const failure = useHeldFailure(query);
  const rows = query.data?.pages[0]?.transactions;
  const list = () => {
    if (failure)
      return <FailedLoad titleAs='h3' title="Couldn't load transactions" failure={failure} />;
    if (!rows)
      return (
        <div role='status'>
          <span className='sr-only'>Loading transactions</span>
          <RowBones count={RECENT_TRANSACTIONS} />
        </div>
      );
    if (rows.length === 0) return <Nothing>No transactions yet</Nothing>;
    return <TransactionRows account={account} rows={rows} />;
  };
  return (
    <PropertyGroup
      title='Transactions'
      data-testid='account-transactions'
      showsAction={rows?.length !== 0}
      action={
        <TextLink to='/transactions' search={{bankAccountIds: [account.id]}}>
          All
        </TextLink>
      }
    >
      {list()}
    </PropertyGroup>
  );
}

function TransactionRows({account, rows}: {account: BankAccount; rows: BankTransaction[]}) {
  const {items, longest} = useListedAmounts(rows, useKnownCurrency());
  return (
    <FigureRoom as='column' longest={longest}>
      <ul className='@container/rows flex flex-col'>
        {items.map(({transaction, ...line}) => (
          <li key={transaction.id}>
            <RowLink
              look='list'
              to='/transactions'
              search={{bankAccountIds: [account.id], transactionId: transaction.id}}
              leading={<PaymentMark transaction={transaction} />}
              {...drawTransaction({
                ...line,
                account: null,
                transaction,
                dateInDetail: transaction.date && shortDate(transaction.date),
              })}
            />
          </li>
        ))}
      </ul>
    </FigureRoom>
  );
}

export function AccountImports({
  accountId,
  imports,
  isStale,
  onImport,
  onOpenImport,
}: {
  accountId: string;
  imports: BankImportSummary[];
  isStale: boolean;
  onImport: (event: MouseEvent<HTMLElement>) => void;
  onOpenImport: (summary: BankImportSummary, event: MouseEvent<HTMLElement>) => void;
}) {
  const [isWhole, setIsWhole] = useState(false);
  const shown = isWhole ? imports : imports.slice(0, IMPORTS_SHOWN);
  const more = imports.length - shown.length;
  return (
    <PropertyGroup
      title='Imports'
      data-testid='account-imports'
      action={
        <Button variant={isStale ? 'soft' : 'text'} onClick={onImport}>
          {isStale || imports.length > 0 ? 'Import a newer file' : 'Import a file'}
        </Button>
      }
    >
      {imports.length === 0 ? (
        <Nothing>No imports yet</Nothing>
      ) : (
        <ul className='@container/rows flex flex-col'>
          {shown.map((summary) => (
            <li key={summary.id}>
              <ImportRow
                summary={summary}
                except={accountId}
                onOpen={(event) => onOpenImport(summary, event)}
              />
            </li>
          ))}
        </ul>
      )}
      {more > 0 && (
        <Button variant='text' className='self-start' onClick={() => setIsWhole(true)}>
          Show {more} more
        </Button>
      )}
    </PropertyGroup>
  );
}
