import {Link} from '@tanstack/react-router';

import {MerchantLogoTile} from '@/features/banking/components/merchant-logo-tile';
import {resolveBankTransactionDisplayTitle} from '@/features/banking/utils/formatters';
import {categoryLabel} from '@/features/dashboard/utils/format';
import {formatMoney} from '@/features/dashboard/utils/money';

import {useOneOffPurchases} from '../api/use-one-off-purchases';
import {type SpendingPeriod, formatDay} from '../utils/spending-period';
import {SPENDING_LINK} from '../utils/spending-row-classes';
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
      failure={isError ? {error, retry: refetch} : undefined}
      rows={oneOffs?.purchases.map((transaction) => (
        <li key={transaction.id}>
          <Link
            to='/transactions'
            search={{transactionId: transaction.id}}
            className={SPENDING_LINK}
          >
            <MerchantLogoTile transaction={transaction} />
            {/* With large text an amount that leaves the name no room goes below it. */}
            <span className='col-span-2 flex min-w-0 flex-wrap items-center gap-x-3'>
              <span className='min-w-0 flex-[1_1_6rem]'>
                <span className='block truncate text-body'>
                  {resolveBankTransactionDisplayTitle(transaction)}
                </span>
                <span className='block truncate text-body-small text-muted-foreground'>
                  {[
                    ...(transaction.date ? [formatDay(transaction.date)] : []),
                    categoryLabel(transaction.category ?? ''),
                  ].join(' · ')}
                </span>
              </span>
              <span className='ml-auto numeric text-body whitespace-nowrap'>
                {formatMoney(
                  Math.abs(Number(transaction.amountInBaseCurrency)),
                  oneOffs.baseCurrency,
                )}
              </span>
            </span>
          </Link>
        </li>
      ))}
    />
  );
}
