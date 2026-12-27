import type {LinkProps} from '@tanstack/react-router';
import type {BankTransaction} from '@wisp/contracts';
import type {Ref} from 'react';

import {FigureRoom} from '@/components/core/figure';
import {RowLink} from '@/components/core/row';
import {RowList} from '@/components/core/row-list';
import {useListedAmounts} from '@/features/banking/api/use-listed-amounts';
import {PaymentMark} from '@/features/banking/components/merchant-mark';
import {drawTransaction} from '@/features/banking/components/transaction-drawing';
import {useKnownCurrency} from '@/features/reporting-currency/api/use-reporting-currency';

import {shortDate} from '../utils/lines';

export function TransactionLinks({
  transactions,
  today,
  linkTo,
  ref,
}: {
  ref?: Ref<HTMLUListElement>;
  transactions: BankTransaction[];
  today: string;
  linkTo: (id: string) => Pick<LinkProps, 'to' | 'search' | 'state' | 'resetScroll'>;
}) {
  const {items, longest} = useListedAmounts(transactions, useKnownCurrency());
  return (
    <FigureRoom as='column' longest={longest}>
      <RowList ref={ref} columns={2}>
        {items.map(({transaction, account, isAccountAwaited, second}) => (
          <li key={transaction.id} className='@container/rows min-h-row'>
            <RowLink
              look='list'
              leading={<PaymentMark transaction={transaction} />}
              {...drawTransaction({
                transaction,
                account,
                isAccountAwaited,
                second,
                dateInDetail: shortDate(
                  transaction.date,
                  transaction.date?.slice(0, 4) !== today.slice(0, 4),
                ),
              })}
              {...linkTo(transaction.id)}
            />
          </li>
        ))}
      </RowList>
    </FigureRoom>
  );
}
