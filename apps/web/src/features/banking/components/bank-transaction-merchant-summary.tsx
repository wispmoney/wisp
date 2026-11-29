import {Link} from '@tanstack/react-router';
import {ChevronRight} from 'lucide-react';
import type {ReactNode} from 'react';

import {formatMonth} from '@/features/dashboard/utils/month';
import {latestWindow} from '@/features/dashboard/utils/period-window';
import {useGetMerchant} from '@/features/merchants/api/use-get-merchant';
import {useGetMerchantPeriods} from '@/features/merchants/api/use-get-merchant-periods';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useLocalDate} from '@/hooks/use-local-date';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';

import {formatBankTransactionDate} from '../utils/formatters';

/**
 * The payment's merchant or person over time, at the top of its group in the details: what was paid there in all,
 * over how many payments since when and about how much each, then the last twelve months as quiet bars with this
 * month in the series colour. Payment history opens the merchant in Insights.
 */
export function BankTransactionMerchantSummary({
  merchantGroupId,
  children,
}: {
  merchantGroupId: string;
  /** Rows between the figures and Payment history, such as the series the payment repeats in. */
  children?: ReactNode;
}) {
  return (
    <>
      <div className='grid gap-4 p-4' data-testid='merchant-summary'>
        <MerchantFigures merchantGroupId={merchantGroupId} />
        <MonthBars merchantGroupId={merchantGroupId} />
      </div>
      {children}
      <Link
        to='/insights'
        search={{merchant: merchantGroupId}}
        className='flex min-h-12 items-center justify-between gap-3 px-4 text-body text-primary hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
      >
        Payment history
        <ChevronRight aria-hidden='true' className='size-4 shrink-0' />
      </Link>
    </>
  );
}

function MerchantFigures({merchantGroupId}: {merchantGroupId: string}) {
  const {merchant, isError} = useGetMerchant(merchantGroupId);
  const accepted = useFiguresCurrencyAccepted();
  if (isError)
    return <p className='text-body-small text-muted-foreground'>Totals unavailable right now.</p>;
  if (!merchant)
    return (
      <div role='status' aria-label='Loading totals' className='grid h-11 gap-1.5'>
        <span className='h-4 w-2/3 animate-pulse rounded-sm bg-muted' />
        <span className='h-3.5 w-1/2 animate-pulse rounded-sm bg-muted' />
      </div>
    );
  const currency =
    merchant.baseCurrency && accepted(merchant.baseCurrency) ? merchant.baseCurrency : null;
  const payments = `${merchant.paymentCount.toLocaleString()} ${merchant.paymentCount === 1 ? 'payment' : 'payments'}`;
  return (
    <div className='grid min-w-0 gap-0.5'>
      <p className='text-body wrap-anywhere'>
        {currency ? (
          <>
            <span className='numeric font-medium'>
              {formatCurrency(Math.abs(Number(merchant.paid)), currency)}
            </span>{' '}
            across {payments}
          </>
        ) : (
          payments
        )}
      </p>
      {(merchant.firstDate || (currency && merchant.averagePayment)) && (
        <p className='text-body-small text-muted-foreground'>
          {merchant.firstDate && `Since ${formatBankTransactionDate(merchant.firstDate)}`}
          {merchant.firstDate && currency && merchant.averagePayment && ' · '}
          {currency &&
            merchant.averagePayment &&
            `about ${formatCurrency(Math.abs(Number(merchant.averagePayment)), currency)} each`}
        </p>
      )}
    </div>
  );
}

function MonthBars({merchantGroupId}: {merchantGroupId: string}) {
  const asOf = useLocalDate();
  const range = latestWindow('month');
  // `useLocalDate` can lag the clock by a moment after midnight; the API refuses a range ending after `asOf`.
  const to = range.to > asOf ? asOf : range.to;
  const {periods} = useGetMerchantPeriods(merchantGroupId, 'month', range.from, to, asOf);
  const shown = periods?.interval === 'month' ? periods.periods : [];
  if (shown.length === 0) return null;
  const max = Math.max(...shown.map((period) => Number(period.spent)), 0);
  return (
    // The figures above say it in words; the bars only show its shape.
    <div aria-hidden='true' data-testid='merchant-months'>
      <div className='flex h-12 items-end gap-1'>
        {shown.map((period, index) => (
          <span
            key={period.start}
            className={cn(
              'flex-1 rounded-xs',
              index === shown.length - 1 ? 'bg-chart-primary' : 'bg-chart-primary/35',
            )}
            // A month with nothing keeps a hairline, so the twelve months still read as a row.
            style={{height: max > 0 ? `${Math.max((Number(period.spent) / max) * 100, 4)}%` : '4%'}}
          />
        ))}
      </div>
      <div className='mt-1 flex justify-between text-caption text-muted-foreground'>
        <span>{formatMonth(shown[0].start.slice(0, 7), 'MMM yyyy')}</span>
        <span>This month</span>
      </div>
    </div>
  );
}
