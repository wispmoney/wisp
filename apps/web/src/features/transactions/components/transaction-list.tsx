import {deepEqual} from '@tanstack/react-router';
import type {BankTransaction, BankTransactionDayTotal} from '@wisp/contracts';
import {parseISO} from 'date-fns';
import {type ComponentProps, memo, useLayoutEffect, useRef, useState} from 'react';

import {FigureRoom} from '@/components/core/figure';
import {GroupHeading} from '@/components/core/group-heading';
import {type ListedTransaction, useListedAmounts} from '@/features/banking/api/use-listed-amounts';
import {useKnownCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {cn} from '@/utils/cn';
import {netAmount} from '@/utils/format-currency';
import {useAmountsHidden} from '@/utils/hidden-amounts';

import {dayName, dayTitle} from '../utils/lines';
import {DatedRoom} from './dated-room';
import {ListedDay} from './listed-day';
import {type RowPicking, TransactionRow} from './transaction-row';

type RowActions = {
  open: (id: string, trigger: HTMLButtonElement) => void;
  toggle?: RowPicking['toggle'];
};

type TransactionListProps = {
  transactions: BankTransaction[];
  byDay: boolean;
  withYear: boolean;
  today: string;
  openId?: string;
  dayTotals?: Map<string, BankTransactionDayTotal & {currency: string}>;
  picking?: Omit<RowPicking, 'isPicked'> & {isPicked: (id: string) => boolean};
  onOpen: RowActions['open'];
};

const LIST = 'flex flex-col [&_button]:scroll-below-group';

type ListedRowProps = {row: ComponentProps<typeof TransactionRow>; areAmountsHidden: boolean};

const ListedRow = memo(function ListedRow({row}: ListedRowProps) {
  return <TransactionRow {...row} />;
}, deepEqual);

function useSteadyActions(actions: RowActions) {
  const latest = useRef(actions);
  useLayoutEffect(() => {
    latest.current = actions;
  });
  const [steady] = useState<Required<RowActions>>(() => ({
    open: (...opened) => latest.current.open(...opened),
    toggle: (...toggled) => latest.current.toggle?.(...toggled),
  }));
  return steady;
}

export function TransactionList({
  transactions,
  byDay,
  withYear,
  today,
  openId,
  dayTotals,
  picking,
  onOpen,
}: TransactionListProps) {
  const {items, longest} = useListedAmounts(transactions, useKnownCurrency());
  const {open, toggle} = useSteadyActions({open: onOpen, toggle: picking?.toggle});
  const areAmountsHidden = useAmountsHidden();
  const now = parseISO(today);
  const clearOfBar = picking?.active && '[&_button]:scroll-mb-(--bar-room)';
  const row = (
    {transaction, ...drawn}: ListedTransaction,
    index: number,
    rows: ListedTransaction[],
  ) => {
    const next = rows[index + 1];
    return (
      <ListedRow
        key={transaction.id}
        areAmountsHidden={areAmountsHidden}
        row={{
          transaction,
          ...drawn,
          dated: byDay ? false : {withYear},
          open: transaction.id === openId,
          picking: picking && {...picking, isPicked: picking.isPicked(transaction.id), toggle},
          isNextPicked: next !== undefined && picking?.isPicked(next.transaction.id),
          onOpen: open,
        }}
      />
    );
  };

  if (!byDay)
    return (
      <DatedRoom
        withYear={withYear}
        longest={longest}
        data-testid='bank-transaction-ledger'
        className={cn(clearOfBar)}
      >
        <ul aria-label='Transactions' className={LIST}>
          {items.map(row)}
        </ul>
      </DatedRoom>
    );

  const days = new Map<string, ListedTransaction[]>();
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
          <ListedDay
            key={day}
            name={dayName(day, now)}
            transactions={rows.map(({transaction}) => transaction)}
            total={totals ? `${totals.count} ${totals.net} ${totals.currency}` : null}
          >
            <GroupHeading
              title={title}
              value={
                totals &&
                totals.count > 1 && (
                  <span data-testid='ledger-day-total'>
                    <span className='sr-only'>Day total </span>
                    {netAmount(Number(totals.net), totals.currency)}
                  </span>
                )
              }
            />
            <ul className={LIST}>{rows.map(row)}</ul>
          </ListedDay>
        );
      })}
    </FigureRoom>
  );
}
