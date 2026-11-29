import {useQueryClient} from '@tanstack/react-query';
import {Link} from '@tanstack/react-router';
import type {MerchantGroup, MerchantGroupPeriod} from '@wisp/contracts';
import {ChevronRight} from 'lucide-react';
import type {ReactNode} from 'react';

import {LoadErrorState} from '@/components/shared/state-message';
import {axisTicks} from '@/features/dashboard/utils/chart-axis';
import {formatMonth} from '@/features/dashboard/utils/month';
import {latestWindow} from '@/features/dashboard/utils/period-window';
import {merchantQueryKeys} from '@/features/merchants/api/merchant-query-keys';
import {useGetMerchant} from '@/features/merchants/api/use-get-merchant';
import {useGetMerchantPeriods} from '@/features/merchants/api/use-get-merchant-periods';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useLocalDate} from '@/hooks/use-local-date';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';

import {formatBankTransactionDate} from '../utils/formatters';

/**
 * The payment's merchant or person over time, at the top of its group in the details: what was paid there in all,
 * over how many payments since when and about how much each, then the last twelve months as bars on one round
 * scale, this month in full colour and money in green. Payment history opens the merchant in Insights.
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
  const {merchant, isError, error, refetch} = useGetMerchant(merchantGroupId);
  const queryClient = useQueryClient();
  const accepted = useFiguresCurrencyAccepted();
  if (isError)
    return (
      <LoadErrorState
        size='section'
        title="Couldn't load this payee's totals"
        error={error}
        // The months below wait on this one alert, so trying again fetches them too.
        onRetry={() =>
          Promise.all([
            refetch(),
            queryClient.refetchQueries({
              queryKey: [...merchantQueryKeys.root, 'periods', merchantGroupId],
            }),
          ])
        }
      />
    );
  if (!merchant)
    return (
      <div role='status' aria-label='Loading totals' className='grid h-11 gap-1.5'>
        <span className='h-4 w-2/3 animate-pulse rounded-sm bg-muted' />
        <span className='h-3.5 w-1/2 animate-pulse rounded-sm bg-muted' />
      </div>
    );
  // An amount only while every row has one: payments still converting, or with no rate yet, are in no total.
  const currency =
    merchant.baseCurrency &&
    accepted(merchant.baseCurrency) &&
    merchant.excluded.missingBaseAmount === 0
      ? merchant.baseCurrency
      : null;
  const incoming = receivesOnly(merchant);
  // Without an amount the count is every row, since `paymentCount` counts only the payments in `paid`. A payer is told
  // by what came in alone: its rows' count also holds any left out of that amount.
  const count = currency ? merchant.paymentCount : merchant.count;
  const payments = `${count.toLocaleString()} ${count === 1 ? 'payment' : 'payments'}`;
  return (
    <div className='grid min-w-0 gap-0.5'>
      <p className='text-body wrap-anywhere'>
        {currency ? (
          <>
            <span className='numeric font-medium'>
              {formatCurrency(
                Math.abs(Number(incoming ? merchant.received : merchant.paid)),
                currency,
              )}
            </span>{' '}
            {incoming ? 'received' : `across ${payments}`}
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

/** No payments out, only money in: pay, or a friend paying back. */
function receivesOnly(merchant: Pick<MerchantGroup, 'paymentCount' | 'received'>) {
  return merchant.paymentCount === 0 && Number(merchant.received) > 0;
}

function MonthBars({merchantGroupId}: {merchantGroupId: string}) {
  const {merchant, isError: merchantFailed} = useGetMerchant(merchantGroupId);
  const accepted = useFiguresCurrencyAccepted();
  const asOf = useLocalDate();
  const range = latestWindow('month', asOf);
  const {periods, isPlaceholderData, isError, error, refetch} = useGetMerchantPeriods(
    merchantGroupId,
    'month',
    range.from,
    range.to,
    asOf,
  );
  // A failure of the totals above already says the payee couldn't load, and its Try again fetches these too.
  if (merchantFailed) return null;
  if (isError)
    return (
      <LoadErrorState
        size='section'
        title="Couldn't load this payee's months"
        error={error}
        onRetry={() => refetch()}
      />
    );
  // Until this window's own months arrive, and the payee's totals that say whether they are paid or received, their
  // room is kept, so nothing under them moves, and an earlier window's months never show under This month.
  if (!periods || !merchant || isPlaceholderData || periods.interval !== 'month')
    return (
      <span
        role='status'
        aria-label='Loading months'
        className='block h-17 animate-pulse rounded-sm bg-muted'
      />
    );
  const shown = periods.periods;
  if (shown.length === 0) return null;
  const incoming = receivesOnly(merchant);
  // The months' amounts only while every one of the payee's rows has one, as with its totals above; a month whose
  // payment has no rate yet would otherwise read as nothing.
  const currency =
    periods.baseCurrency &&
    accepted(periods.baseCurrency) &&
    merchant.excluded.missingBaseAmount === 0
      ? periods.baseCurrency
      : null;
  // Signed: a month refunded more than was paid there is negative. Without a currency the bars count payments, as
  // the list does.
  const amountOf = (period: MerchantGroupPeriod) =>
    currency ? Number(incoming ? period.received : period.spent) : period.count;
  // One round money scale with headroom over the tallest month; a month with nothing, or refunded on balance, draws no
  // bar. Counts top out at the busiest month.
  const tallest = Math.max(...shown.map(amountOf), 0);
  const ticks = axisTicks(0, Math.round(tallest * 100));
  const top = currency ? ticks[ticks.length - 1] : Math.max(tallest, 1);
  const label = (period: MerchantGroupPeriod, name: string) =>
    period.complete ? name : `${name} so far`;
  const first = shown[0];
  const last = shown[shown.length - 1];
  return (
    <div data-testid='merchant-months' className='h-17'>
      {/* The bars show the months' shape; this list says each month in words. */}
      <ul className='sr-only' aria-label={incoming ? 'Received per month' : 'Paid per month'}>
        {shown.map((period) => (
          <li key={period.start}>
            {label(period, formatMonth(period.start.slice(0, 7), 'MMMM yyyy'))}:{' '}
            {currency
              ? formatCurrency(amountOf(period), currency)
              : `${period.count} ${period.count === 1 ? 'payment' : 'payments'}`}
          </li>
        ))}
      </ul>
      <div aria-hidden='true' className='flex h-12 items-end gap-1 border-b border-border'>
        {shown.map((period, index) => (
          <span
            key={period.start}
            className={cn(
              'flex-1 rounded-t-xs',
              // Money in is green, money out the series colour; this month in full colour.
              incoming ? 'bg-success' : 'bg-chart-primary',
              index !== shown.length - 1 && 'opacity-60',
            )}
            style={{height: `${(Math.max(amountOf(period), 0) / top) * 100}%`}}
          />
        ))}
      </div>
      <div
        aria-hidden='true'
        className='mt-1 flex h-4 justify-between gap-2 text-caption text-muted-foreground'
      >
        <span className='truncate'>
          {label(first, formatMonth(first.start.slice(0, 7), 'MMM yyyy'))}
        </span>
        <span className='shrink-0'>{label(last, 'This month')}</span>
      </div>
    </div>
  );
}
