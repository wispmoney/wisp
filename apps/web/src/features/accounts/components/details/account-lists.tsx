import type {BankAccount, BankImportSummary, BankTransaction} from '@wisp/contracts';
import {type MouseEvent, useRef, useState} from 'react';

import {Button, TextLink} from '@/components/core/button';
import {EmptyText} from '@/components/core/empty-text';
import {FailedLoad} from '@/components/core/failed-load';
import {FigureRoom} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {PropertyGroup} from '@/components/core/property-row';
import {RowLink} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import {LoadingLabel} from '@/components/shared/loading';
import {ShowRest} from '@/components/shared/show-rest';
import {useListedAmounts} from '@/features/banking/api/use-listed-amounts';
import {PaymentMark} from '@/features/banking/components/merchant-mark';
import {drawTransaction} from '@/features/banking/components/transaction-drawing';
import {shortDate} from '@/features/banking/utils/account-freshness';
import {ImportRow} from '@/features/file-import/components/imports-list';
import {useKnownCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {opensNewTab} from '@/utils/opens-new-tab';

import {RECENT_TRANSACTIONS, type useAccountTransactions} from '../../api/use-account-transactions';

const IMPORTS_SHOWN = 5;

export function RecentTransactions({
  account,
  query,
  onOpen,
}: {
  account: BankAccount;
  onOpen: (id: string) => void;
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
    return <TransactionRows account={account} rows={rows} onOpen={onOpen} />;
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

function TransactionRows({
  account,
  rows,
  onOpen,
}: {
  account: BankAccount;
  rows: BankTransaction[];
  onOpen: (id: string) => void;
}) {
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
              onClick={(event) => {
                if (opensNewTab(event)) return;
                event.preventDefault();
                onOpen(transaction.id);
              }}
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
  const rows = useRef<HTMLUListElement>(null);
  const list = () => {
    if (failure)
      return <FailedLoad titleAs='h3' title="Couldn't load your imports" failure={failure} />;
    if (!imports) return null;
    if (imports.length === 0) return <EmptyText title='No imports yet' />;
    return (
      <ul ref={rows} className='@container/rows flex flex-col'>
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
        <Button variant='text' onClick={onImport}>
          {isStale || shown.length > 0 ? 'Add a newer statement' : 'Add a statement'}
        </Button>
      }
    >
      {list()}
      <ShowRest
        count={(imports?.length ?? 0) - shown.length}
        list={rows}
        onShow={() => setIsWhole(true)}
      />
    </PropertyGroup>
  );
}
