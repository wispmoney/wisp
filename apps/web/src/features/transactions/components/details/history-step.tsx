import type {BankTransaction, MerchantGroup} from '@wisp/contracts';

import {FailedLoad} from '@/components/core/failed-load';
import {Figure} from '@/components/core/figure';
import {ListEnd} from '@/components/core/list-end';
import {Row} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import {describeFailure} from '@/components/shared/load-failure';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {MerchantMark, PaymentMark} from '@/features/banking/components/merchant-mark';
import {
  formatBankTransactionCategory,
  resolveBankTransactionDisplayTitle,
} from '@/features/banking/utils/formatters';
import {useGetMerchant} from '@/features/merchants/api/use-get-merchant';
import {useGetMerchantTransactions} from '@/features/merchants/api/use-get-merchant-transactions';
import {countLabel, merchantSummary} from '@/features/merchants/utils/merchant-format';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {formatCurrency} from '@/utils/format-currency';

import {shortDate, signedAmount} from '../../utils/lines';

const PAGE_SIZE = 10;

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
  const title = resolveBankTransactionDisplayTitle(transaction);
  const {merchant} = useGetMerchant(merchantGroupId);
  const {rowAccount} = useActiveBankAccounts();
  const pages = useGetMerchantTransactions(merchantGroupId);
  const failure = useHeldFailure(pages, pages.data === undefined);
  const rows = pages.data?.pages.flatMap((page) => page.transactions) ?? [];
  const total = pages.data?.pages[pages.data.pages.length - 1]?.total ?? merchant?.count ?? 0;
  return (
    <div className='flex flex-col'>
      <div className='flex items-center gap-3 pb-4'>
        <MerchantMark
          merchant={
            merchant ?? {
              name: title,
              logoUrl: transaction.merchantLogoUrl,
              mainCategory: transaction.category,
            }
          }
          size='identity'
        />
        <span className='min-w-0'>
          <h3 className='truncate font-display text-target text-ink'>{merchant?.name ?? title}</h3>
          {merchant && (
            <span className='block text-detail text-ink-quiet'>{merchantFacts(merchant)}</span>
          )}
        </span>
      </div>
      {pages.isPending && !failure && <RowBones count={3} />}
      {failure && (
        <FailedLoad
          showsCode
          titleAs='h3'
          title="Couldn't load this merchant's transactions"
          failure={failure}
        />
      )}
      <ul aria-label='Merchant transactions' className='@container/rows flex flex-col'>
        {rows.map((row) => (
          <li key={row.id}>
            <Row
              selected={row.id === transaction.id}
              leading={<PaymentMark transaction={row} />}
              title={shortDate(row.date, true)}
              detail={[formatBankTransactionCategory(row.category), rowAccount(row)]
                .filter(Boolean)
                .join(' · ')}
              value={
                <Figure
                  size='amount'
                  longest={{text: signedAmount(Number(row.amount), row.currency)}}
                >
                  {signedAmount(Number(row.amount), row.currency)}
                </Figure>
              }
              onClick={() => onOpen(row.id)}
            />
          </li>
        ))}
      </ul>
      {pages.data && (
        <ListEnd
          pages={pages}
          loaded={rows.length}
          total={total}
          pageSize={PAGE_SIZE}
          noun='transactions'
          failure={pages.isFetchNextPageError ? describeFailure(pages.error).description : null}
        />
      )}
    </div>
  );
}
