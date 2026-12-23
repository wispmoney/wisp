import type {BankTransaction, BankTransactionDayTotal} from '@wisp/contracts';
import {parseISO} from 'date-fns';

import {FigureRoom} from '@/components/core/figure';
import {GroupHeading} from '@/components/core/group-heading';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {cn} from '@/utils/cn';
import {longestOf} from '@/utils/figure-text';

import {dayName, dayTitle, signedAmount} from '../utils/lines';
import {type RowPicking, TransactionRow} from './transaction-row';

type TransactionListProps = {
  transactions: BankTransaction[];
  byDay: boolean;
  today: string;
  openId?: string;
  dayTotals?: Map<string, BankTransactionDayTotal & {currency: string}>;
  picking?: RowPicking;
  onOpen: (id: string, trigger: HTMLButtonElement) => void;
};

const LIST = 'flex flex-col';

function ColumnHeads() {
  return (
    <div
      aria-hidden
      className='sticky top-(--group-top,0) z-10 hidden min-h-column-head grid-cols-[max-content_minmax(0,1.25fr)_minmax(0,1fr)_max(var(--spacing-amount-narrow),var(--figure-column,0px))] items-center gap-row-gap border-b border-rule bg-paper font-text text-column text-ink-quiet wide:grid roomy:grid-cols-[max-content_minmax(0,1.32fr)_minmax(0,1.1fr)_minmax(0,0.55fr)_max(var(--spacing-amount),var(--figure-column,0px))]'
    >
      <span className='min-w-(--lead-width,auto)'>Date</span>
      <span>Merchant</span>
      <span>Category</span>
      <span className='hidden roomy:block'>Account</span>
      <span className='text-right'>Amount</span>
    </div>
  );
}

export function TransactionList({
  transactions,
  byDay,
  today,
  openId,
  dayTotals,
  picking,
  onOpen,
}: TransactionListProps) {
  const {rowAccount} = useActiveBankAccounts();
  const now = parseISO(today);
  const clearOfDock = picking?.active && 'pb-bar-room [&_button]:scroll-mb-bar-room';
  const withYear = transactions.some(
    ({date}) => date !== null && date.slice(0, 4) !== today.slice(0, 4),
  );
  const longest = longestOf(
    transactions.map(({amount, currency}) => ({text: signedAmount(Number(amount), currency)})),
  );
  const row = (transaction: BankTransaction) => (
    <TransactionRow
      key={transaction.id}
      transaction={transaction}
      account={rowAccount(transaction)}
      dated={byDay ? false : {withYear}}
      open={transaction.id === openId}
      picking={picking}
      onOpen={onOpen}
    />
  );

  if (!byDay)
    return (
      <FigureRoom
        as='column'
        longest={longest}
        data-testid='bank-transaction-ledger'
        className={cn(
          '@container/rows',
          withYear
            ? '[--lead-width:var(--spacing-date-year)]'
            : '[--lead-width:var(--spacing-date)]',
          clearOfDock,
        )}
      >
        <ColumnHeads />
        <ul aria-label='Transactions' className={LIST}>
          {transactions.map(row)}
        </ul>
      </FigureRoom>
    );

  const days = new Map<string, BankTransaction[]>();
  for (const transaction of transactions) {
    const day = transaction.date ?? '';
    days.set(day, [...(days.get(day) ?? []), transaction]);
  }

  return (
    <FigureRoom
      as='column'
      longest={longest}
      data-testid='bank-transaction-ledger'
      className={cn('@container/rows flex flex-col gap-2.75', clearOfDock)}
    >
      {[...days].map(([day, rows]) => {
        const title = dayTitle(day, now);
        const totals = dayTotals?.get(day);
        return (
          <section key={day} aria-label={dayName(day, now)}>
            <GroupHeading
              title={title}
              value={
                totals && (
                  <span data-testid='ledger-day-total'>
                    <span className='sr-only'>Day total </span>
                    {signedAmount(Number(totals.net), totals.currency)}
                  </span>
                )
              }
            />
            <ul className={LIST}>{rows.map(row)}</ul>
          </section>
        );
      })}
    </FigureRoom>
  );
}
