import {TransactionListRow} from '@/features/banking/components/transaction-list-row';

import {useOneOffPurchases} from '../api/use-one-off-purchases';
import type {SpendingPeriod} from '../utils/spending-period';
import {PeriodList} from './period-list';

export function OneOffPurchases({period, today}: {period: SpendingPeriod; today: string}) {
  const {oneOffs, isError, error, refetch} = useOneOffPurchases(
    period.interval,
    period.start,
    today,
  );
  return (
    <PeriodList
      title='One-off purchases'
      remember='oneOffs'
      rowClassName='min-h-15'
      failure={isError ? {error, retry: refetch} : undefined}
      rows={oneOffs?.purchases.map((transaction) => (
        <li key={transaction.id}>
          <TransactionListRow
            transaction={transaction}
            inset='bleed'
            link={{to: '/transactions', search: {transactionId: transaction.id}}}
            inMainCurrency={oneOffs.baseCurrency}
          />
        </li>
      ))}
    />
  );
}
