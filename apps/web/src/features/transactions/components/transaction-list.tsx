import type {BankTransaction, BankTransactionDayTotal} from '@wisp/contracts';
import {parseISO} from 'date-fns';

import {GroupHeading} from '@/components/core/group-heading';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {resolveBankTransactionAccountLabel} from '@/features/banking/utils/formatters';
import {cn} from '@/utils/cn';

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
      className='sticky top-(--group-top,0) z-10 hidden min-h-column-head grid-cols-[max-content_minmax(0,1.25fr)_minmax(0,1fr)_var(--spacing-amount-narrow)] items-center gap-row-gap border-b border-rule bg-paper font-text text-column text-ink-quiet wide:grid roomy:grid-cols-[max-content_minmax(0,1.32fr)_minmax(0,1.1fr)_minmax(0,0.55fr)_var(--spacing-amount)]'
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
  const {accounts, needsAccountName} = useActiveBankAccounts();
  const now = parseISO(today);
  const clearOfDock = picking?.active && 'pb-bar-room [&_button]:scroll-mb-bar-clearance';
  const account = (transaction: BankTransaction) => {
    if (accounts.length < 2) return null;
    return needsAccountName(transaction.bankAccountId)
      ? resolveBankTransactionAccountLabel(transaction)
      : transaction.bankName;
  };
  const withYear = transactions.some(
    ({date}) => date !== null && date.slice(0, 4) !== today.slice(0, 4),
  );
  const row = (transaction: BankTransaction) => (
    <TransactionRow
      key={transaction.id}
      transaction={transaction}
      account={account(transaction)}
      dated={byDay ? false : {withYear}}
      open={transaction.id === openId}
      picking={picking}
      onOpen={onOpen}
    />
  );

  if (!byDay)
    return (
      <div
        data-testid='bank-transaction-ledger'
        className={cn(withYear ? '[--lead-width:6.3em]' : '[--lead-width:3.65em]', clearOfDock)}
      >
        <ColumnHeads />
        <ul aria-label='Transactions' className={LIST}>
          {transactions.map(row)}
        </ul>
      </div>
    );

  const days = new Map<string, BankTransaction[]>();
  for (const transaction of transactions) {
    const day = transaction.date ?? '';
    days.set(day, [...(days.get(day) ?? []), transaction]);
  }

  return (
    <div
      data-testid='bank-transaction-ledger'
      className={cn('flex flex-col gap-2.75', clearOfDock)}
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
    </div>
  );
}
