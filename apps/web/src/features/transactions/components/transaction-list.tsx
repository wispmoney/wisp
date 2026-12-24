import type {BankTransaction, BankTransactionDayTotal} from '@wisp/contracts';
import {parseISO} from 'date-fns';

import {FigureRoom} from '@/components/core/figure';
import {GroupHeading} from '@/components/core/group-heading';
import {NARROW_ROWS_WITH_SECOND_VALUES} from '@/components/core/row-columns';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {
  reportingCurrencyKnown,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {cn} from '@/utils/cn';
import {longestOf} from '@/utils/figure-text';

import {type SecondAmount, dayName, dayTitle, secondAmount, signedAmount} from '../utils/lines';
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

type Item = {transaction: BankTransaction; second?: SecondAmount};

const LIST = 'flex flex-col [&_button]:scroll-below-group';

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
  const settings = useReportingCurrency();
  const main = reportingCurrencyKnown(settings) ? settings.data : 'loading';
  const items = transactions.map((transaction) => ({
    transaction,
    second: secondAmount(transaction, main),
  }));
  const now = parseISO(today);
  const clearOfBar = cn(
    'bar-room',
    picking?.active && 'pb-(--bar-room) [&_button]:scroll-mb-(--bar-room)',
  );
  const withYear = transactions.some(
    ({date}) => date !== null && date.slice(0, 4) !== today.slice(0, 4),
  );
  const longest = longestOf(
    items.flatMap(({transaction, second}) => [
      {text: signedAmount(Number(transaction.amount), transaction.currency)},
      {text: second?.text ?? ''},
    ]),
  );
  const row = ({transaction, second}: Item) => (
    <TransactionRow
      key={transaction.id}
      transaction={transaction}
      account={rowAccount(transaction)}
      second={second}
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
          withYear
            ? '[--lead-width:var(--spacing-date-year)]'
            : '[--lead-width:var(--spacing-date)]',
          items.some(({second}) => second) && NARROW_ROWS_WITH_SECOND_VALUES,
          clearOfBar,
        )}
      >
        <ul aria-label='Transactions' className={LIST}>
          {items.map(row)}
        </ul>
      </FigureRoom>
    );

  const days = new Map<string, Item[]>();
  for (const item of items) {
    const day = item.transaction.date ?? '';
    days.set(day, [...(days.get(day) ?? []), item]);
  }

  return (
    <FigureRoom
      as='column'
      longest={longest}
      data-testid='bank-transaction-ledger'
      className={cn('flex flex-col gap-2.75', clearOfBar)}
    >
      {[...days].map(([day, rows]) => {
        const title = dayTitle(day, now);
        const totals = dayTotals?.get(day);
        return (
          <section key={day} aria-label={dayName(day, now)}>
            <GroupHeading
              title={title}
              value={
                totals &&
                totals.count > 1 && (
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
