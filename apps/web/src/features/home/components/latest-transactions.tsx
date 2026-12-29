import type {BankTransaction} from '@wisp/contracts';
import {ChevronRight} from 'lucide-react';

import {TextLink} from '@/components/core/button';
import {EmptyText} from '@/components/core/empty-text';
import {HoldRoom} from '@/components/core/hold-room';
import {RowList} from '@/components/core/row-list';
import {useWide} from '@/components/core/use-wide';
import {useListedAmounts} from '@/features/banking/api/use-listed-amounts';
import type {TransactionsSearch} from '@/features/banking/utils/spending-days';
import {useKnownCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {DatedRoom} from '@/features/transactions/components/dated-room';
import {TransactionRow} from '@/features/transactions/components/transaction-row';
import {useOpenerLinks} from '@/hooks/use-opener';

import {NOTHING_THAT_DAY, inOtherYear, latestHeading} from '../utils/section-names';
import {SectionRowBones} from './home-bones';
import {HomeSection} from './home-section';
import {RememberedRoom} from './remembered-room';

export function LatestTransactions({
  transactions,
  headedTo,
  pickedDay,
  today,
  withYear,
  all,
  roomFor,
  remembersAs,
  isRemembered,
  nothing,
}: {
  transactions: BankTransaction[];
  headedTo: string | undefined;
  pickedDay: string | undefined;
  today: string;
  withYear: boolean;
  all: TransactionsSearch;
  roomFor: number;
  remembersAs: 'latest' | 'chosenLatest';
  isRemembered: boolean;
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
      <RememberedRoom
        as={`${remembersAs}Room`}
        isRemembered={isRemembered && pickedDay === undefined}
      >
        <HoldRoom
          room={
            roomFor > transactions.length
              ? [<SectionRowBones key='rows' part='latest' count={roomFor} still />]
              : []
          }
        >
          {transactions.length === 0 ? (
            <EmptyText
              title={pickedDay ? 'No transactions yet by then' : nothing}
              detail={pickedDay && 'Choose a later day to see its transactions.'}
            />
          ) : (
            <TransactionLines
              search={all}
              transactions={transactions}
              pickedDay={pickedDay}
              today={today}
              withYear={withYear}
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
  withYear,
}: {
  search: TransactionsSearch;
  transactions: BankTransaction[];
  pickedDay: string | undefined;
  today: string;
  withYear: boolean;
}) {
  const wide = useWide();
  const linkFrom = useOpenerLinks('latest');
  const {items, longest} = useListedAmounts(transactions, useKnownCurrency());
  return (
    <DatedRoom withYear={withYear} longest={longest}>
      <RowList>
        {items.map(({transaction, ...drawn}) => (
          <TransactionRow
            key={transaction.id}
            transaction={transaction}
            {...drawn}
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
    </DatedRoom>
  );
}

export function AllTransactionsLink({search}: {search: TransactionsSearch}) {
  const linkFrom = useOpenerLinks('latest');
  return (
    <TextLink
      {...linkFrom('all', {to: '/transactions', search})}
      trailingIcon={<ChevronRight aria-hidden />}
    >
      All
    </TextLink>
  );
}
