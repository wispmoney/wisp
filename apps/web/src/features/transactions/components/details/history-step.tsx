import type {BankTransaction, MerchantGroup} from '@wisp/contracts';

import {FailedLoad} from '@/components/core/failed-load';
import {FigureRoom} from '@/components/core/figure';
import {ListEnd} from '@/components/core/list-end';
import {Row} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import {loadFailureText} from '@/components/shared/load-failure';
import {useListedAmounts} from '@/features/banking/api/use-listed-amounts';
import {PaymentMark} from '@/features/banking/components/merchant-mark';
import {drawTransaction} from '@/features/banking/components/transaction-drawing';
import {resolveBankTransactionDisplayTitle} from '@/features/banking/utils/formatters';
import {useGetMerchant} from '@/features/merchants/api/use-get-merchant';
import {useGetMerchantTransactions} from '@/features/merchants/api/use-get-merchant-transactions';
import {PaymentMerchantMark} from '@/features/merchants/components/payment-merchant-mark';
import {merchantSummary} from '@/features/merchants/utils/merchant-format';
import {useKnownCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {withoutIbans} from '@/utils/account-numbers';
import {countLabel} from '@/utils/count-label';
import {formatCurrency} from '@/utils/format-currency';

import {shortDate} from '../../utils/lines';

function merchantFacts(merchant: MerchantGroup) {
  const {baseCurrency, count, spent} = merchant;
  const {notInTotals} = merchantSummary(merchant);
  return [
    countLabel(count, 'transaction'),
    'All accounts',
    baseCurrency && Number(spent) > 0 && `${formatCurrency(Number(spent), baseCurrency)} spent`,
    notInTotals === count && 'Not in totals',
    notInTotals > 0 && notInTotals < count && `${notInTotals.toLocaleString()} not in totals`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function HistoryStep({
  transaction,
  onOpen,
}: {
  transaction: BankTransaction;
  onOpen: (id: string) => void;
}) {
  const merchantGroupId = transaction.merchantGroupId!;
  const {merchant} = useGetMerchant(merchantGroupId);
  const name =
    withoutIbans(merchant?.name ?? '') || resolveBankTransactionDisplayTitle(transaction);
  const pages = useGetMerchantTransactions(merchantGroupId);
  const failure = useHeldFailure(pages);
  const rows = pages.data?.pages.flatMap((page) => page.transactions) ?? [];
  const {items, longest} = useListedAmounts(rows, useKnownCurrency());
  return (
    <div className='flex flex-col'>
      <div className='flex items-center gap-3 pb-4'>
        <PaymentMerchantMark payment={transaction} name={name} />
        <span className='min-w-0'>
          <h3 className='truncate font-display text-target text-ink'>{name}</h3>
          {merchant && (
            <span className='block text-detail text-ink-quiet'>{merchantFacts(merchant)}</span>
          )}
        </span>
      </div>
      {pages.isPending && !failure && <RowBones count={3} />}
      {failure && (
        <FailedLoad
          titleAs='h3'
          title="Couldn't load this merchant's transactions"
          failure={failure}
        />
      )}
      <FigureRoom as='column' longest={longest}>
        <ul aria-label='Merchant transactions' className='@container/rows flex flex-col'>
          {items.map(({transaction: row, ...line}) => (
            <li key={row.id}>
              <Row
                selected={row.id === transaction.id}
                leading={<PaymentMark transaction={row} />}
                {...drawTransaction({
                  ...line,
                  transaction: row,
                  name: shortDate(row.date, true),
                })}
                onClick={() => onOpen(row.id)}
              />
            </li>
          ))}
        </ul>
      </FigureRoom>
      {pages.data && (
        <ListEnd
          pages={pages}
          loaded={rows.length}
          noun='transactions'
          failure={
            pages.isFetchNextPageError
              ? loadFailureText("Couldn't load more transactions", pages.error)
              : null
          }
        />
      )}
    </div>
  );
}
