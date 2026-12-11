import {useQueryClient} from '@tanstack/react-query';
import {Link} from '@tanstack/react-router';
import type {
  BankTransaction,
  BankTransactionRecurring,
  MerchantGroup,
  MerchantGroupPeriod,
} from '@wisp/contracts';
import {ChevronRight, History, type LucideIcon, Repeat, Store} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {CurrencyAmount} from '@/components/shared/currency-amount';
import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Skeleton} from '@/components/ui/skeleton';
import {ChartTable} from '@/features/dashboard/components/chart-table';
import {Bone, TextBone} from '@/features/dashboard/components/loading';
import {
  PanelBarChart,
  type PanelChartNote,
  PanelChartTitle,
} from '@/features/dashboard/components/panel-bar-chart';
import {formatMonth} from '@/features/dashboard/utils/month';
import {PANEL_CHART_HEIGHTS} from '@/features/dashboard/utils/panel-chart-heights';
import {latestWindow} from '@/features/dashboard/utils/period-window';
import {merchantQueryKeys} from '@/features/merchants/api/merchant-query-keys';
import {useGetMerchant} from '@/features/merchants/api/use-get-merchant';
import {useGetMerchantPeriods} from '@/features/merchants/api/use-get-merchant-periods';
import {countLabel, receivesOnly} from '@/features/merchants/utils/merchant-format';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useLocalDate} from '@/hooks/use-local-date';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';

import {useGetBankTransactionRecurring} from '../api/use-get-bank-transaction-recurring';
import {type NearbyScope, useGetNearbyTransactions} from '../api/use-get-nearby-transactions';
import {RECURRING_CADENCE_LABELS} from '../types/recurring-series';
import {formatBankTransactionDate} from '../utils/formatters';
import {MerchantLogoTile} from './merchant-logo-tile';

/** Fewer months than this with a payment in the window draw no bars: one or two bars say nothing the payments don't. */
const MIN_MONTHS_FOR_BARS = 3;

/**
 * The currency a merchant's figures are shown in, or null while any of its rows has no amount in it: payments still
 * converting, or with no rate yet, are in no total, and a month holding one would read as less than was paid.
 */
function useFiguresCurrency(merchant: MerchantGroup | undefined) {
  const accepted = useFiguresCurrencyAccepted();
  return (baseCurrency: string | null) =>
    baseCurrency && merchant && accepted(baseCurrency) && merchant.excluded.missingBaseAmount === 0
      ? baseCurrency
      : null;
}

const ROW_LINK =
  'hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';

export function BankTransactionHistory({
  transaction,
  onPaymentHistory,
}: {
  transaction: BankTransaction;
  onPaymentHistory: (merchantGroupId: string, from: HTMLElement) => void;
}) {
  const asOf = useLocalDate();
  const recurring = useGetBankTransactionRecurring(transaction.id, asOf);
  const {merchantGroupId} = transaction;

  // A series payment stands among its series, so each row can be said against the one before it.
  const nearbyScope = (): NearbyScope | null => {
    if (recurring.isPending) return null;
    if (recurring.data) return {seriesKey: recurring.data.key};
    if (merchantGroupId) return {merchantGroupId};
    return null;
  };
  const scope = nearbyScope();
  const seriesLink = () => {
    if (recurring.isError)
      return (
        <LoadErrorState
          size='section'
          className='px-4'
          title="Couldn't load recurring details"
          error={recurring.error}
          onRetry={recurring.refetch}
        />
      );
    if (recurring.data) return <SeriesRow series={recurring.data} />;
    return null;
  };
  const series = seriesLink();
  if (!merchantGroupId && !series) return null;
  return (
    <>
      <div className='-mx-4' data-testid='transaction-links'>
        {merchantGroupId && (
          <MerchantRow
            transaction={transaction}
            merchantGroupId={merchantGroupId}
            onPaymentHistory={onPaymentHistory}
          />
        )}
        {series}
      </div>
      {merchantGroupId ? (
        <MerchantHistory
          transaction={transaction}
          merchantGroupId={merchantGroupId}
          scope={scope}
          onPaymentHistory={onPaymentHistory}
        />
      ) : (
        scope && (
          <HistorySection transaction={transaction} note={null}>
            <NearbyPayments
              transaction={transaction}
              scope={scope}
              rows={3}
              onPaymentHistory={onPaymentHistory}
            />
          </HistorySection>
        )
      )}
    </>
  );
}

function HistorySection({
  transaction,
  note,
  children,
}: {
  transaction: BankTransaction;
  note: PanelChartNote | null;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={`history-${transaction.id}`}
      data-testid='transaction-history'
      className='grid grid-cols-1 gap-1 has-[>div:empty]:hidden'
    >
      <PanelChartTitle id={`history-${transaction.id}`} title='History' note={note} />
      <div className='-mx-4'>{children}</div>
    </section>
  );
}

function MerchantHistory({
  transaction,
  merchantGroupId,
  scope,
  onPaymentHistory,
}: {
  transaction: BankTransaction;
  merchantGroupId: string;
  /** Null while it is still unknown whether the payment belongs to a series. */
  scope: NearbyScope | null;
  onPaymentHistory: (merchantGroupId: string, from: HTMLElement) => void;
}) {
  const {merchant, isError, error, refetch} = useGetMerchant(merchantGroupId);
  const queryClient = useQueryClient();
  const [note, setNote] = useState<PanelChartNote | null>(null);
  const firstPayment = merchant !== undefined && merchant.count <= 1;
  const content = () => {
    if (isError)
      return (
        <>
          <LoadErrorState
            size='section'
            className='px-4'
            title="Couldn't load this merchant's totals"
            error={error}
            // The months wait on this one alert, so trying again fetches them too.
            onRetry={() =>
              Promise.all([
                refetch(),
                queryClient.refetchQueries({
                  queryKey: [...merchantQueryKeys.root, 'periods', merchantGroupId],
                }),
              ])
            }
          />
          <NearbyPayments
            transaction={transaction}
            scope={scope}
            rows={3}
            onPaymentHistory={onPaymentHistory}
          />
        </>
      );
    if (firstPayment)
      return (
        <StateMessage
          size='section'
          className='px-4 py-2'
          icon={History}
          title={`First payment ${transaction.direction === 'INCOME' ? 'from' : 'to'} ${merchant.name}`}
          description='Later ones will show up here.'
        />
      );
    return (
      <>
        <MonthChart merchantGroupId={merchantGroupId} date={transaction.date} onNote={setNote} />
        <NearbyPayments
          transaction={transaction}
          scope={scope}
          rows={Math.min(3, merchant?.count ?? 3)}
          onPaymentHistory={onPaymentHistory}
        />
      </>
    );
  };
  return (
    <HistorySection transaction={transaction} note={note}>
      {content()}
    </HistorySection>
  );
}

const NAV_ROW = `grid min-h-15 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2 text-left ${ROW_LINK}`;

/** A row that opens another panel: that panel's icon and kind, as its header shows them, then what it holds. */
function NavRowContent({
  icon: Icon,
  kind,
  title,
  detail,
}: {
  icon: LucideIcon;
  kind: string;
  title: ReactNode;
  detail: ReactNode;
}) {
  return (
    <>
      <span
        data-testid='nav-row-icon'
        className='flex size-9 shrink-0 items-center justify-center rounded-full border bg-muted text-muted-foreground'
      >
        <Icon aria-hidden='true' className='size-4' />
      </span>
      <span className='min-w-0'>
        <span className='block text-label text-muted-foreground'>{kind}</span>
        <span className='block truncate font-medium'>{title}</span>
        <span data-testid='nav-row-detail' className='block text-body-small text-muted-foreground'>
          {detail}
        </span>
      </span>
      <ChevronRight className='size-4 shrink-0 text-muted-foreground' aria-hidden='true' />
    </>
  );
}

function MerchantRow({
  transaction,
  merchantGroupId,
  onPaymentHistory,
}: {
  transaction: BankTransaction;
  merchantGroupId: string;
  onPaymentHistory: (merchantGroupId: string, from: HTMLElement) => void;
}) {
  const {merchant, isError} = useGetMerchant(merchantGroupId);
  const figuresCurrency = useFiguresCurrency(merchant);
  const detail = () => {
    if (isError) return null;
    if (!merchant) return <TextBone className='w-[12em]' />;
    const currency = figuresCurrency(merchant.baseCurrency);
    const incoming = receivesOnly(merchant);
    // `paymentCount` counts only the payments in `paid`. Without that amount, or for a payer told by what came in, the
    // count is every row, left-out ones included.
    const count = currency && !incoming ? merchant.paymentCount : merchant.count;
    const amount =
      currency &&
      `${incoming ? '+' : ''}${formatCurrency(Math.abs(Number(incoming ? merchant.received : merchant.paid)), currency)}`;
    const since =
      merchant.firstDate && ` since ${formatMonth(merchant.firstDate.slice(0, 7), 'MMM yyyy')}`;
    return `${[countLabel(count, 'payment'), amount].filter(Boolean).join(' · ')}${since || ''}`;
  };
  return (
    <button
      type='button'
      data-testid='merchant-link'
      onClick={(event) => onPaymentHistory(merchantGroupId, event.currentTarget)}
      className={NAV_ROW}
    >
      <NavRowContent
        icon={Store}
        kind='Merchant'
        title={merchant?.name ?? transaction.displayDescription}
        detail={detail()}
      />
    </button>
  );
}

function SeriesRow({series}: {series: BankTransactionRecurring}) {
  return (
    <Link
      to='/recurring'
      search={{series: series.key}}
      data-testid='recurring-series'
      className={NAV_ROW}
    >
      <NavRowContent
        icon={Repeat}
        kind='Recurring payment'
        title={RECURRING_CADENCE_LABELS[series.cadence]}
        detail={
          series.status === 'ENDED'
            ? 'Ended'
            : `Next expected ${formatBankTransactionDate(series.nextExpectedDate)}`
        }
      />
    </Link>
  );
}

function NearbyPayments({
  transaction,
  scope,
  rows,
  onPaymentHistory,
}: {
  transaction: BankTransaction;
  scope: NearbyScope | null;
  rows: number;
  onPaymentHistory: (merchantGroupId: string, from: HTMLElement) => void;
}) {
  const {shown, below, total, isError, error, refetch} = useGetNearbyTransactions(
    scope,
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
  if (!shown)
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
  if (shown.length < 2) return null;
  return (
    <>
      <PaymentRows
        transaction={transaction}
        payments={shown}
        below={below}
        compare={scope !== null && 'seriesKey' in scope}
      />
      {scope && total !== null && total > shown.length && (
        <AllPaymentsRow scope={scope} total={total} onPaymentHistory={onPaymentHistory} />
      )}
    </>
  );
}

const ALL_ROW = `flex min-h-11 w-full items-center gap-1 border-t px-4 py-1.5 text-left text-body-small text-muted-foreground hover:text-foreground ${ROW_LINK}`;

/** Opens the panel that lists every payment History stands among: the series', else the merchant's. */
function AllPaymentsRow({
  scope,
  total,
  onPaymentHistory,
}: {
  scope: NearbyScope;
  total: number;
  onPaymentHistory: (merchantGroupId: string, from: HTMLElement) => void;
}) {
  const label = (
    <>
      <span className='min-w-0 flex-1'>All {total} payments</span>
      <ChevronRight aria-hidden='true' className='size-4 shrink-0' />
    </>
  );
  if ('seriesKey' in scope)
    return (
      <Link
        to='/recurring'
        search={{series: scope.seriesKey}}
        data-testid='history-all-payments'
        className={ALL_ROW}
      >
        {label}
      </Link>
    );
  return (
    <button
      type='button'
      data-testid='history-all-payments'
      onClick={(event) => onPaymentHistory(scope.merchantGroupId, event.currentTarget)}
      className={ALL_ROW}
    >
      {label}
    </button>
  );
}

type Payment = Pick<BankTransaction, 'id' | 'date' | 'amount' | 'currency'>;

function PaymentRows({
  transaction,
  payments,
  below,
  compare,
}: {
  transaction: BankTransaction;
  payments: Payment[];
  /** The payment under the last row, which that row is said against. */
  below: Payment | null;
  /** Says each payment against the one before it: only payments of one series are alike enough. */
  compare: boolean;
}) {
  return (
    <ul aria-label='Payments around this one' className='divide-y'>
      {payments.map((payment, index) => {
        const current = payment.id === transaction.id;
        const before = payments[index + 1] ?? below;
        const change = compare && before ? changeFrom(payment, before) : null;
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
                className={`${rowClassName} wash-selection`}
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

function changeFrom(payment: Payment, before: Payment) {
  if (before.currency !== payment.currency) return null;
  const cents =
    Math.round(Math.abs(Number(payment.amount)) * 100) -
    Math.round(Math.abs(Number(before.amount)) * 100);
  if (cents === 0) return null;
  return `${formatCurrency(Math.abs(cents) / 100, payment.currency)} ${cents > 0 ? 'more' : 'less'} than before`;
}

function MonthChart({
  merchantGroupId,
  date,
  onNote,
}: {
  merchantGroupId: string;
  date: string | null;
  onNote: (note: PanelChartNote | null) => void;
}) {
  const {merchant} = useGetMerchant(merchantGroupId);
  const figuresCurrency = useFiguresCurrency(merchant);
  const asOf = useLocalDate();
  const range = latestWindow('month', asOf);
  const {periods, isPlaceholderData, isError, error, refetch} = useGetMerchantPeriods(
    merchantGroupId,
    'month',
    range.from,
    range.to,
    asOf,
  );
  if (merchant && merchant.count < MIN_MONTHS_FOR_BARS) return null;
  if (isError)
    return (
      <LoadErrorState
        size='section'
        className='px-4'
        title="Couldn't load this merchant's months"
        error={error}
        onRetry={() => refetch()}
      />
    );
  // Until this window's own months arrive, and the merchant's totals that say whether they are paid or received, their
  // room is kept, so nothing under them moves, and an earlier window's months never show under This month.
  if (!periods || !merchant || isPlaceholderData || periods.interval !== 'month')
    return (
      <div className='px-4 pb-2'>
        <Skeleton
          role='status'
          aria-label='Loading months'
          className={cn('rounded-sm', PANEL_CHART_HEIGHTS.compact)}
        />
      </div>
    );
  const shown = periods.periods;
  if (shown.filter((period) => period.count > 0).length < MIN_MONTHS_FOR_BARS) return null;
  const incoming = receivesOnly(merchant);
  const currency = figuresCurrency(periods.baseCurrency);
  // Net and signed: a month refunded more than was paid there is money back, drawn as the other direction's bar.
  // Without a currency the bars count payments, as the list does.
  const netOf = (period: MerchantGroupPeriod) =>
    currency ? Number(incoming ? period.received : period.spent) : period.count;
  const amountText = (period: MerchantGroupPeriod) => {
    if (!currency) return countLabel(period.count, 'payment');
    const net = netOf(period);
    const money = formatCurrency(Math.abs(net), currency);
    if (net >= 0) return `${incoming ? '+' : ''}${money}`;
    return incoming ? `${money} paid back` : `+${money} back`;
  };
  const label = (period: MerchantGroupPeriod, name: string) =>
    period.complete ? name : `${name} so far`;
  const holds = (period: MerchantGroupPeriod) =>
    date !== null && period.start <= date && date <= period.end;
  const selected = shown.findIndex(holds);
  const monthName = (period: MerchantGroupPeriod, pattern: string) =>
    formatMonth(period.start.slice(0, 7), pattern);
  const back = shown.some((period) => netOf(period) < 0);
  const moneyMeasure = incoming ? 'Received' : 'Paid';
  const measure = currency ? moneyMeasure : 'Payments';
  return (
    <div data-testid='merchant-months' className='px-4 pb-2'>
      <PanelBarChart
        rows={shown.map((period) => ({
          amount: Math.max(0, netOf(period)),
          ...(back ? {back: Math.max(0, -netOf(period))} : {}),
        }))}
        series={[
          {key: 'amount', tone: incoming ? 'in' : 'out'},
          ...(back
            ? [{key: 'back', tone: incoming ? ('out' as const) : ('in' as const), outlined: true}]
            : []),
        ]}
        currency={currency}
        label={`${measure} per month, ${monthName(shown[0], 'MMM yyyy')} to ${monthName(shown[shown.length - 1], 'MMM yyyy')}. The table below lists every month.`}
        xLabel={(index) => label(shown[index], monthName(shown[index], 'MMM yyyy'))}
        xTicks={[0, shown.length - 1]}
        faded={selected < 0 ? (index) => !shown[index].complete : (index) => index !== selected}
        size='compact'
        onInspect={(index) => {
          const period = index === null ? undefined : shown[index];
          onNote(
            period
              ? {
                  when: label(period, monthName(period, 'MMM yyyy')),
                  amount: amountText(period),
                  detail: currency ? countLabel(period.count, 'payment') : undefined,
                }
              : null,
          );
        }}
      />
      <ChartTable
        caption={`${measure} per month`}
        columns={
          currency ? ['Month', incoming ? 'Received' : 'Paid', 'Payments'] : ['Month', 'Payments']
        }
        rows={shown.map((period) => ({
          key: period.start,
          cells: [
            `${label(period, monthName(period, 'MMMM yyyy'))}${holds(period) ? ", this payment's month" : ''}`,
            ...(currency ? [amountText(period)] : []),
            countLabel(period.count, 'payment'),
          ],
        }))}
      />
    </div>
  );
}
