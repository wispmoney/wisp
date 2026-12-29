import type {BankAccount, BankImportSummary, BankTransaction} from '@wisp/contracts';
import {type MouseEvent, useState} from 'react';

import {Button, TextLink} from '@/components/core/button';
import {EmptyText} from '@/components/core/empty-text';
import {FailedLoad} from '@/components/core/failed-load';
import {FigureRoom} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {PropertyGroup} from '@/components/core/property-row';
import {RowLink} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import {LoadingLabel} from '@/components/shared/loading';
import {useListedAmounts} from '@/features/banking/api/use-listed-amounts';
import {PaymentMark} from '@/features/banking/components/merchant-mark';
import {drawTransaction} from '@/features/banking/components/transaction-drawing';
import {shortDate} from '@/features/banking/utils/account-freshness';
import {ImportRow} from '@/features/file-import/components/imports-list';
import {useKnownCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {formatCount} from '@/utils/count';

import {RECENT_TRANSACTIONS, type useAccountTransactions} from '../../api/use-account-transactions';

const IMPORTS_SHOWN = 5;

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
      return (
        <HoldRoom room={[<RowBones key='rows' still count={RECENT_TRANSACTIONS} />]}>
          <FailedLoad titleAs='h3' title="Couldn't load transactions" failure={failure} />
        </HoldRoom>
      );
    if (!rows)
      return (
        <div role='status'>
          <LoadingLabel>Loading transactions</LoadingLabel>
          <RowBones count={RECENT_TRANSACTIONS} />
        </div>
      );
    if (rows.length === 0)
      return (
        <EmptyText
          title='No transactions yet'
          detail='They appear here once the account has some.'
        />
      );
    return <TransactionRows account={account} rows={rows} />;
  };
  return (
    <PropertyGroup
      title='Transactions'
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
  failure,
  isStale,
  onImport,
  onOpenImport,
}: {
  accountId: string;
  imports: BankImportSummary[] | undefined;
  failure: ReturnType<typeof useHeldFailure>;
  isStale: boolean;
  onImport: (event: MouseEvent<HTMLElement>) => void;
  onOpenImport: (summary: BankImportSummary, event: MouseEvent<HTMLElement>) => void;
}) {
  const [isWhole, setIsWhole] = useState(false);
  const shown = imports?.slice(0, isWhole ? undefined : IMPORTS_SHOWN) ?? [];
  const more = (imports?.length ?? 0) - shown.length;
  const list = () => {
    if (failure)
      return <FailedLoad titleAs='h3' title="Couldn't load your imports" failure={failure} />;
    if (!imports) return null;
    if (imports.length === 0) return <EmptyText title='No imports yet' />;
    return (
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
    );
  };
  return (
    <PropertyGroup
      title='Imports'
      action={
        <span className={isStale ? 'flex pb-2' : 'contents'}>
          <Button variant={isStale ? 'soft' : 'text'} onClick={onImport}>
            {isStale || shown.length > 0 ? 'Add a newer statement' : 'Add a statement'}
          </Button>
        </span>
      }
    >
      {list()}
      {more > 0 && (
        <Button variant='text' className='self-start' onClick={() => setIsWhole(true)}>
          Show {formatCount(more)} more
        </Button>
      )}
    </PropertyGroup>
  );
}
