import type {BankTransaction} from '@wisp/contracts';
import {ChevronRight} from 'lucide-react';

import {TextLink} from '@/components/core/button';
import {FigureRoom} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {RowList} from '@/components/core/row-list';
import {useWide} from '@/components/core/use-wide';
import type {TransactionsSearch} from '@/features/banking/utils/spending-days';
import {TransactionRow} from '@/features/transactions/components/transaction-row';
import {useListedAmounts} from '@/features/transactions/hooks/use-listed-amounts';
import {useOpenerLinks} from '@/hooks/use-opener';

import {NOTHING_THAT_DAY, inOtherYear, latestHeading} from '../utils/section-names';
import {SectionRowBones} from './home-bones';
import {HomeSection, SectionNote} from './home-section';
import {RememberedRoom} from './remembered-room';

export function LatestTransactions({
  transactions,
  headedTo,
  pickedDay,
  today,
  all,
  roomFor,
  remembersAs,
  nothing,
}: {
  transactions: BankTransaction[];
  headedTo: string | undefined;
  pickedDay: string | undefined;
  today: string;
  all: TransactionsSearch;
  roomFor: number;
  remembersAs: 'latest' | 'chosenLatest';
  nothing: string;
}) {
  const isNothingThatDay = pickedDay !== undefined && transactions[0]?.date !== pickedDay;
  return (
    <HomeSection
      part='latest'
      note={isNothingThatDay && NOTHING_THAT_DAY}
      {...latestHeading(headedTo, today)}
      action={<AllTransactionsLink search={all} />}
    >
      <RememberedRoom as={`${remembersAs}Room`} isRemembered={pickedDay === undefined}>
        <HoldRoom
          room={
            roomFor > transactions.length
              ? [<SectionRowBones key='rows' part='latest' count={roomFor} still />]
              : []
          }
        >
          {transactions.length === 0 ? (
            <SectionNote>{pickedDay ? 'No transactions yet by then.' : nothing}</SectionNote>
          ) : (
            <TransactionLines
              search={all}
              transactions={transactions}
              pickedDay={pickedDay}
              today={today}
            />
          )}
        </HoldRoom>
      </RememberedRoom>
    </HomeSection>
  );
}

function TransactionLines({
  search,
  transactions,
  pickedDay,
  today,
}: {
  search: TransactionsSearch;
  transactions: BankTransaction[];
  pickedDay: string | undefined;
  today: string;
}) {
  const wide = useWide();
  const linkFrom = useOpenerLinks('latest');
  const {items, longest} = useListedAmounts(transactions);
  const hasYears = transactions.some(({date}) => inOtherYear(date, today));
  return (
    <FigureRoom
      as='column'
      longest={longest}
      className={
        hasYears ? '[--lead-width:var(--spacing-date-year)]' : '[--lead-width:var(--spacing-date)]'
      }
    >
      <RowList>
        {items.map(({transaction, account, isAccountAwaited, second}) => (
          <TransactionRow
            key={transaction.id}
            transaction={transaction}
            account={account}
            isAccountAwaited={isAccountAwaited}
            second={second}
            dated={{
              withYear: inOtherYear(transaction.date, today),
              onSecondLine: !wide,
              standsOut: transaction.date === pickedDay,
            }}
            link={linkFrom(transaction.id, {
              to: '/transactions',
              search: {...search, transactionId: transaction.id},
            })}
          />
        ))}
      </RowList>
    </FigureRoom>
  );
}

export function AllTransactionsLink({search}: {search: TransactionsSearch}) {
  const linkFrom = useOpenerLinks('latest');
  return (
    <TextLink {...linkFrom('all', {to: '/transactions', search})}>
      All
      <ChevronRight aria-hidden />
    </TextLink>
  );
}
