import {useQueryClient} from '@tanstack/react-query';
import {Link} from '@tanstack/react-router';
import type {
  BankTransaction,
  BankTransactionRecurring,
  MerchantGroup,
  MerchantGroupPeriod,
} from '@wisp/contracts';
import {ChevronRight, History, Repeat} from 'lucide-react';
import type {ReactNode} from 'react';

import {CurrencyAmount} from '@/components/shared/currency-amount';
import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Bone, TextBone} from '@/features/dashboard/components/loading';
import {axisTicks} from '@/features/dashboard/utils/chart-axis';
import {formatMonth} from '@/features/dashboard/utils/month';
import {latestWindow} from '@/features/dashboard/utils/period-window';
import {merchantQueryKeys} from '@/features/merchants/api/merchant-query-keys';
import {useGetMerchant} from '@/features/merchants/api/use-get-merchant';
import {useGetMerchantNearbyTransactions} from '@/features/merchants/api/use-get-merchant-nearby-transactions';
import {useGetMerchantPeriods} from '@/features/merchants/api/use-get-merchant-periods';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useLocalDate} from '@/hooks/use-local-date';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';

import {useGetBankTransactionRecurring} from '../api/use-get-bank-transaction-recurring';
import {RECURRING_CADENCE_LABELS} from '../types/recurring-series';
import {formatBankTransactionDate} from '../utils/formatters';
import {MerchantLogoTile} from './merchant-logo-tile';

/** Fewer months than this with a payment in the window draw no bars: one or two bars say nothing the payments don't. */
const MIN_MONTHS_FOR_BARS = 3;

const ROW_LINK =
  'hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';

/**
 * The rows of a transaction's History card: the payee's totals and months, its series, the payments around this one
 * and the way into the payee's full history. Renders nothing when the transaction has no payee group and no series.
 */
export function BankTransactionHistory({
  transaction,
  onPaymentHistory,
}: {
  transaction: BankTransaction;
  onPaymentHistory: (merchantGroupId: string, from: HTMLElement) => void;
}) {
  const asOf = useLocalDate();
  const recurring = useGetBankTransactionRecurring(transaction.id, asOf);
  const series = recurring.isError ? (
    <LoadErrorState
      size='section'
      className='px-4'
      title="Couldn't load recurring details"
      error={recurring.error}
      onRetry={recurring.refetch}
    />
  ) : recurring.data ? (
    <SeriesRow series={recurring.data} />
  ) : null;
  const compare = Boolean(recurring.data);
  if (!transaction.merchantGroupId) {
    if (!series) return null;
    return (
      <>
        {series}
        {recurring.data && (
          <PaymentRows
            transaction={transaction}
            payments={recurring.data.payments.map((payment) => ({
              ...payment,
              date: payment.transactionDate || payment.bookingDate,
            }))}
            compare
          />
        )}
      </>
    );
  }
  return (
    <MerchantHistory
      transaction={transaction}
      merchantGroupId={transaction.merchantGroupId}
      series={series}
      compare={compare}
      onPaymentHistory={onPaymentHistory}
    />
  );
}

function MerchantHistory({
  transaction,
  merchantGroupId,
  series,
  compare,
  onPaymentHistory,
}: {
  transaction: BankTransaction;
  merchantGroupId: string;
  series: ReactNode;
  compare: boolean;
  onPaymentHistory: (merchantGroupId: string, from: HTMLElement) => void;
}) {
  const {merchant} = useGetMerchant(merchantGroupId);
  // The group's only row is this one: there is no history to sum, chart or list yet.
  const first = merchant !== undefined && merchant.count <= 1;
  return (
    <>
      <div className='grid gap-4 p-4' data-testid='merchant-summary'>
        {first ? (
          <StateMessage
            size='section'
            className='py-0'
            icon={History}
            title={`First payment ${transaction.direction === 'INCOME' ? 'from' : 'to'} ${merchant.name}`}
            description='Later ones will show up here.'
          />
        ) : (
          <>
            <MerchantFigures merchantGroupId={merchantGroupId} />
            <MonthBars merchantGroupId={merchantGroupId} date={transaction.date} />
          </>
        )}
      </div>
      {series}
      {!first && (
        <NearbyPayments
          transaction={transaction}
          merchantGroupId={merchantGroupId}
          compare={compare}
          rows={Math.min(3, merchant?.count ?? 3)}
        />
      )}
      {!first && (
        <button
          type='button'
          onClick={(event) => onPaymentHistory(merchantGroupId, event.currentTarget)}
          className={`flex min-h-12 w-full items-center gap-3 px-4 text-left text-body text-primary ${ROW_LINK}`}
        >
          <span className='flex-1'>Payment history</span>
          {merchant && (
            <span aria-hidden='true' className='numeric text-body-small text-muted-foreground'>
              {merchant.count.toLocaleString()}
            </span>
          )}
          <ChevronRight aria-hidden='true' className='size-4 shrink-0' />
        </button>
      )}
    </>
  );
}

function SeriesRow({series}: {series: BankTransactionRecurring}) {
  return (
    <Link
      to='/recurring'
      search={{series: series.key}}
      data-testid='recurring-series'
      className={`flex min-h-14 items-center gap-3 px-4 py-3 ${ROW_LINK}`}
    >
      <span
        aria-hidden='true'
        className='grid size-8 shrink-0 place-items-center rounded-full border border-transaction-tile-border bg-transaction-tile text-transaction-tile-foreground'
      >
        <Repeat className='size-4' />
      </span>
      <span className='min-w-0 flex-1'>
        <span className='block text-label text-muted-foreground'>Recurring payment</span>
        <span data-testid='recurring-summary' className='block'>
          <span className='block font-medium'>{RECURRING_CADENCE_LABELS[series.cadence]}</span>
          <span className='block text-body-small text-muted-foreground'>
            {series.status === 'ENDED'
              ? 'Ended'
              : `Next expected ${formatBankTransactionDate(series.nextExpectedDate)}`}
          </span>
        </span>
      </span>
      <ChevronRight className='size-4 shrink-0 text-muted-foreground' aria-hidden='true' />
    </Link>
  );
}

function NearbyPayments({
  transaction,
  merchantGroupId,
  compare,
  rows,
}: {
  transaction: BankTransaction;
  merchantGroupId: string;
  compare: boolean;
  rows: number;
}) {
  const {transactions, isError, error, refetch} = useGetMerchantNearbyTransactions(
    merchantGroupId,
    transaction,
  );
  if (transaction.date === null) return null;
  if (isError)
    return (
      <LoadErrorState
        size='section'
        className='px-4'
        title="Couldn't load the payments around this one"
        error={error}
        onRetry={() => refetch()}
      />
    );
  if (!transactions)
    return (
      <ul role='status' aria-label='Loading payments' className='divide-y'>
        {Array.from({length: rows}, (_, index) => (
          <li key={index} className='flex h-15 items-center gap-3 px-4'>
            <Bone className='size-9 rounded-full' />
            <span className='flex-1 text-body'>
              <TextBone className='w-[7em]' />
            </span>
            <span className='text-body'>
              <TextBone className='w-[4em]' />
            </span>
          </li>
        ))}
      </ul>
    );
  if (transactions.length < 2) return null;
  return <PaymentRows transaction={transaction} payments={transactions} compare={compare} />;
}

type Payment = Pick<BankTransaction, 'id' | 'date' | 'amount' | 'currency'>;

/** Payments of one payee or series, newest first, this one marked; the others open in these details. */
function PaymentRows({
  transaction,
  payments,
  compare,
}: {
  transaction: BankTransaction;
  payments: Payment[];
  /** Says how far each payment moved from the one before it, for a bill whose amount can change. */
  compare: boolean;
}) {
  return (
    <ul aria-label='Payments around this one' className='divide-y'>
      {payments.map((payment, index) => {
        const current = payment.id === transaction.id;
        const change = compare ? changeFrom(payment, payments[index + 1]) : null;
        const note = [current && 'This payment', change].filter(Boolean).join(' · ');
        const content = (
          <>
            <MerchantLogoTile transaction={transaction} />
            <span className='min-w-0 flex-1'>
              <span className='block truncate text-body'>
                {formatBankTransactionDate(payment.date)}
              </span>
              {note && (
                <span className='block truncate text-body-small text-muted-foreground'>{note}</span>
              )}
            </span>
            <span className='numeric text-body'>
              <CurrencyAmount amount={Number(payment.amount)} currency={payment.currency} />
            </span>
          </>
        );
        const rowClassName = 'flex h-15 items-center gap-3 px-4';
        return (
          <li key={payment.id}>
            {current ? (
              <div
                data-testid='history-payment'
                aria-current='true'
                className={`${rowClassName} selected-edge wash-selection`}
              >
                {content}
              </div>
            ) : (
              <Link
                to='.'
                search={(prev) => ({...prev, transactionId: payment.id})}
                state={(prev) => ({transactionOpenedAt: prev.transactionOpenedAt})}
                data-testid='history-payment'
                className={`${rowClassName} ${ROW_LINK}`}
              >
                {content}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function changeFrom(payment: Payment, before: Payment | undefined) {
  if (!before || before.currency !== payment.currency) return null;
  const cents =
    Math.round(Math.abs(Number(payment.amount)) * 100) -
    Math.round(Math.abs(Number(before.amount)) * 100);
  if (cents === 0) return null;
  return `${formatCurrency(Math.abs(cents) / 100, payment.currency)} ${cents > 0 ? 'more' : 'less'} than before`;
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
      <div role='status' aria-label='Loading totals' className='flex h-10 gap-8'>
        {['w-14', 'w-24', 'w-16'].map((width) => (
          <span key={width} className='grid content-between'>
            <Bone className={cn('h-3 rounded-sm', width)} />
            <Bone className={cn('h-4 rounded-sm', width)} />
          </span>
        ))}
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
  // `paymentCount` counts only the payments in `paid`. Without that amount, or for a payer told by what came in, the
  // count is every row, left-out ones included.
  const count = currency && !incoming ? merchant.paymentCount : merchant.count;
  return (
    <dl className='flex flex-wrap gap-x-8 gap-y-3'>
      <Figure label='Payments' numeric>
        {count.toLocaleString()}
      </Figure>
      {currency && (
        <Figure
          label={incoming ? 'Received' : 'Paid'}
          numeric
          className={incoming && 'text-success'}
        >
          {formatCurrency(Math.abs(Number(incoming ? merchant.received : merchant.paid)), currency)}
        </Figure>
      )}
      {merchant.firstDate && (
        <Figure label='Since'>{formatMonth(merchant.firstDate.slice(0, 7), 'MMM yyyy')}</Figure>
      )}
    </dl>
  );
}

function Figure({
  label,
  numeric = false,
  className,
  children,
}: {
  label: string;
  numeric?: boolean;
  className?: string | false;
  children: ReactNode;
}) {
  return (
    <div data-testid='history-figure' className='min-w-0'>
      <dt className='text-label text-muted-foreground'>{label}</dt>
      <dd className={cn('font-medium whitespace-nowrap', numeric && 'numeric', className)}>
        {children}
      </dd>
    </div>
  );
}

function receivesOnly(merchant: Pick<MerchantGroup, 'paymentCount' | 'received'>) {
  return merchant.paymentCount === 0 && Number(merchant.received) > 0;
}

function MonthBars({merchantGroupId, date}: {merchantGroupId: string; date: string | null}) {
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
  // Too few payments for three months of bars: no room is kept for them.
  if (merchant && merchant.count < MIN_MONTHS_FOR_BARS) return null;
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
  if (shown.filter((period) => period.count > 0).length < MIN_MONTHS_FOR_BARS) return null;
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
  const holds = (period: MerchantGroupPeriod) =>
    date !== null && period.start <= date && date <= period.end;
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
            {holds(period) && ", this payment's month"}
          </li>
        ))}
      </ul>
      <div aria-hidden='true' className='flex h-12 items-end gap-1 border-b border-border'>
        {shown.map((period) => (
          <span
            key={period.start}
            data-current={holds(period) || undefined}
            className={cn(
              'flex-1 rounded-t-xs',
              incoming ? 'bg-success' : 'bg-chart-primary',
              !holds(period) && 'opacity-40',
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
