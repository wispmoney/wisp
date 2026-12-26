import type {BankTransaction} from '@wisp/contracts';
import {ChevronRight} from 'lucide-react';
import {Fragment, type ReactNode, type Ref} from 'react';

import {TextLink} from '@/components/core/button';
import {FigureRoom} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {RowLink} from '@/components/core/row';
import {RowList} from '@/components/core/row-list';
import {useWide} from '@/components/core/use-wide';
import {CategoryMark, MerchantMark} from '@/features/banking/components/merchant-mark';
import type {TransactionsSearch} from '@/features/banking/utils/spending-days';
import {
  drawTransaction,
  shownCategoryOf,
} from '@/features/transactions/components/transaction-drawing';
import {useListedAmounts} from '@/features/transactions/hooks/use-listed-amounts';
import {shortDate} from '@/features/transactions/utils/lines';
import {useOpenerLinks} from '@/hooks/use-opener';
import {cn} from '@/utils/cn';

import {useRememberedRoom} from '../hooks/use-remembered-room';
import {NOTHING_THAT_DAY, inOtherYear, latestHeading} from '../utils/section-names';
import {SectionRowBones} from './home-bones';
import {HomeSection, SectionNote} from './home-section';

export function LatestTransactions({
  transactions,
  to,
  pickedDay,
  today,
  all,
  roomFor,
}: {
  transactions: BankTransaction[];
  to: string | undefined;
  pickedDay: string | undefined;
  today: string;
  all: TransactionsSearch;
  roomFor: number;
}) {
  const list = useRememberedRoom<HTMLUListElement>('latestRoom', !to && transactions.length > 0);
  if (transactions.length === 0 && !to) return null;
  const isNothingThatDay = pickedDay !== undefined && transactions[0]?.date !== pickedDay;
  return (
    <HomeSection
      part='latest'
      note={isNothingThatDay && NOTHING_THAT_DAY}
      {...latestHeading(to, today)}
      action={<AllTransactionsLink search={all} />}
    >
      <HoldRoom
        room={
          roomFor > transactions.length
            ? [<SectionRowBones key='rows' part='latest' count={roomFor} still />]
            : []
        }
      >
        {transactions.length === 0 ? (
          <SectionNote>No transactions yet by then.</SectionNote>
        ) : (
          <TransactionLines
            ref={list}
            transactions={transactions}
            pickedDay={pickedDay}
            today={today}
          />
        )}
      </HoldRoom>
    </HomeSection>
  );
}

function TransactionLines({
  ref,
  transactions,
  pickedDay,
  today,
}: {
  ref: Ref<HTMLUListElement>;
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
      <RowList ref={ref}>
        {items.map(({transaction, account, second}) => {
          const day = shortDate(transaction.date, inOtherYear(transaction.date, today));
          const date = (
            <span className={cn(transaction.date === pickedDay && 'font-medium text-ink')}>
              {day}
            </span>
          );
          const {detail, ...drawn} = drawTransaction({
            transaction,
            account,
            second,
            dateBefore: wide ? day : undefined,
          });
          const row = wide
            ? {
                lead: <span aria-hidden>{date}</span>,
                cells: [
                  <Fragment key='category'>
                    <CategoryMark transaction={transaction} size='cell' />
                    <span>{shownCategoryOf(transaction)}</span>
                  </Fragment>,
                  account && <span key='account'>{account}</span>,
                ] as [ReactNode, ReactNode],
                detail,
              }
            : {
                detail: (
                  <>
                    {date} · {detail}
                  </>
                ),
              };
          return (
            <li key={transaction.id} className='@container/rows min-h-row'>
              <RowLink
                look='list'
                leading={<MerchantMark transaction={transaction} />}
                {...drawn}
                {...row}
                {...linkFrom(transaction.id, {
                  to: '/transactions',
                  search: {transactionId: transaction.id},
                })}
              />
            </li>
          );
        })}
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
