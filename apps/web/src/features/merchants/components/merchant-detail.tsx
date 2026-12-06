import {Link} from '@tanstack/react-router';
import type {CashFlowInterval, MerchantGroup, MerchantGroupPeriod} from '@wisp/contracts';
import {format} from 'date-fns';
import {ArrowLeft, X} from 'lucide-react';
import {useState} from 'react';
import {Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis} from 'recharts';

import {LoadMore} from '@/components/shared/load-more';
import {LoadErrorState} from '@/components/shared/state-message';
import {TextAction} from '@/components/shared/text-action';
import {Button} from '@/components/ui/button';
import {ChartContainer, ChartTooltip} from '@/components/ui/chart';
import {ScrollArea, ScrollBar} from '@/components/ui/scroll-area';
import {Skeleton} from '@/components/ui/skeleton';
import {TransactionListRow} from '@/features/banking/components/transaction-list-row';
import {formatBankTransactionDate} from '@/features/banking/utils/formatters';
import {ChartCardHeader} from '@/features/dashboard/components/chart-card';
import {TileRowsSkeleton} from '@/features/dashboard/components/loading';
import {axisFormatter, axisTicks} from '@/features/dashboard/utils/chart-axis';
import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import {formatMoney, formatWholeMoney, toCents} from '@/features/dashboard/utils/money';
import {formatMonth} from '@/features/dashboard/utils/month';
import {latestWindow} from '@/features/dashboard/utils/period-window';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {useLocalDate} from '@/hooks/use-local-date';
import {cn} from '@/utils/cn';

import {useGetMerchantPeriods} from '../api/use-get-merchant-periods';
import {useGetMerchantTransactions} from '../api/use-get-merchant-transactions';
import {countLabel, formatFrequency, receivesOnly} from '../utils/merchant-format';
import {MerchantTile} from './merchant-tile';

export function MerchantDetail({
  merchant,
  onBack,
  backLabel,
  keepListView = false,
  currentTransactionId,
  onClose,
}: {
  merchant: MerchantGroup;
  onBack?: () => void;
  backLabel: string;
  /** Opens a payment in the Transactions list as it is now, instead of filtering it to this merchant. */
  keepListView?: boolean;
  /** The transaction whose details opened this history, marked in its list. */
  currentTransactionId?: string;
  onClose: () => void;
}) {
  const currency = merchant.baseCurrency;
  const hasIncome = toCents(merchant.received) > 0;
  const incomeOnly = receivesOnly(merchant);
  const frequency = formatFrequency(merchant);
  const excluded = merchant.excluded.missingBaseAmount;
  const count = incomeOnly ? merchant.count : merchant.paymentCount;
  const since = merchant.firstDate
    ? ` since ${formatMonth(merchant.firstDate.slice(0, 7), 'MMM yyyy')}`
    : '';

  return (
    <div className='@container relative grid grid-cols-1 gap-5'>
      <MerchantPanelButtons onBack={onBack} backLabel={backLabel} onClose={onClose} />
      <header className='grid justify-items-center gap-2 text-center'>
        <MerchantTile merchant={merchant} className='size-14' />
        <h2 className='mt-1 max-w-full px-10 text-section-title leading-snug wrap-anywhere'>
          {merchant.name}
        </h2>
        <p
          data-testid='merchant-total'
          className={cn(
            'max-w-full numeric text-3xl leading-tight font-medium tracking-tight wrap-anywhere',
            incomeOnly && 'text-success',
          )}
        >
          {incomeOnly
            ? `+${formatMoney(merchant.received, currency)}`
            : formatMoney(merchant.spent, currency)}
        </p>
        <div className='grid gap-0.5 text-body-small text-muted-foreground'>
          <p>
            {incomeOnly ? 'Received' : 'Spent'} across {countLabel(count, 'payment')}
            {since}
          </p>
          {toCents(merchant.refunded) > 0 && (
            <p>
              <span className='numeric'>{formatMoney(merchant.paid, currency)}</span> paid,{' '}
              <span className='numeric'>{formatMoney(merchant.refunded, currency)}</span> refunded
            </p>
          )}
          {hasIncome && !incomeOnly && (
            <p>
              <span className='numeric text-success'>
                +{formatMoney(merchant.received, currency)}
              </span>{' '}
              received
            </p>
          )}
        </div>
      </header>

      <section aria-label='All-time totals' className='grid grid-cols-1 gap-2'>
        <dl className='grid grid-cols-1 overflow-hidden rounded-lg border bg-card @xs:grid-cols-2 [&>div+div]:border-t @xs:[&>div:nth-child(2)]:border-t-0 @xs:[&>div:nth-child(even)]:border-l'>
          {merchant.averagePayment !== null && (
            <Fact
              label='Average payment'
              value={formatMoney(merchant.averagePayment, currency)}
              numeric
            />
          )}
          {frequency && <Fact label='How often' value={frequency} />}
          {merchant.firstDate && merchant.firstDate !== merchant.lastDate && (
            <Fact label='First payment' value={formatBankTransactionDate(merchant.firstDate)} />
          )}
          {merchant.lastDate && (
            <Fact
              label={merchant.firstDate === merchant.lastDate ? 'Paid on' : 'Latest payment'}
              value={formatBankTransactionDate(merchant.lastDate)}
            />
          )}
        </dl>
        {excluded > 0 && (
          <p className='px-1 text-body-small text-muted-foreground'>
            {countLabel(excluded, 'transaction')} without a converted amount{' '}
            {excluded === 1 ? 'is' : 'are'} not counted.
          </p>
        )}
      </section>

      {/* A chart of one or two payments says nothing their list doesn't. */}
      {merchant.count >= 3 && <PeriodsCard merchant={merchant} hasIncome={hasIncome} />}

      {merchant.variants.length > 1 && (
        <section className='grid grid-cols-1 gap-2' aria-label='Names on your statements'>
          <div className='px-1'>
            <h2 className='text-card-title'>Names on your statements</h2>
            <p className='mt-0.5 text-body-small text-muted-foreground'>
              Counted together as {merchant.name}.
            </p>
          </div>
          <ul className='divide-y overflow-hidden rounded-lg border bg-card'>
            {merchant.variants.map((variant) => (
              <li
                key={variant.key}
                className='grid min-h-15 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-2 text-body'
              >
                <span className='min-w-0'>
                  <span className='block wrap-anywhere'>{variant.name}</span>
                  <span className='block text-body-small text-muted-foreground'>
                    {countLabel(variant.count, 'transaction')}
                  </span>
                </span>
                <span className='numeric whitespace-nowrap'>
                  {formatMoney(variant.spent, currency)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Transactions
        merchant={merchant}
        keepListView={keepListView}
        currentTransactionId={currentTransactionId}
      />
    </div>
  );
}

const ROUND_BUTTON =
  'absolute -top-3 z-10 size-9 rounded-full bg-muted text-muted-foreground hover:bg-accent max-sm:size-11';

/** Back and Close in the corners where the transaction details keep their Close, so leaving moves nothing. */
/** A details panel's round Back and Close, pinned to its top corners. */
export function MerchantPanelButtons({
  onBack,
  backLabel,
  onClose,
  closeLabel = 'Close merchant',
}: {
  onBack?: () => void;
  backLabel: string;
  onClose: () => void;
  closeLabel?: string;
}) {
  return (
    <>
      {onBack && (
        <Button
          variant='ghost'
          size='icon'
          onClick={onBack}
          aria-label={`Back to ${backLabel.toLowerCase()}`}
          className={cn(ROUND_BUTTON, '-left-1')}
        >
          <ArrowLeft aria-hidden />
        </Button>
      )}
      <Button
        variant='ghost'
        size='icon'
        onClick={onClose}
        aria-label={closeLabel}
        className={cn(ROUND_BUTTON, '-right-1')}
      >
        <X aria-hidden />
      </Button>
    </>
  );
}

function Fact({label, value, numeric = false}: {label: string; value: string; numeric?: boolean}) {
  return (
    <div data-testid='merchant-fact' className='min-w-0 px-4 py-3'>
      <dt className='truncate text-label text-muted-foreground'>{label}</dt>
      <dd
        className={cn(
          'mt-0.5 text-body font-medium',
          numeric ? 'numeric whitespace-nowrap' : 'wrap-anywhere',
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function PeriodsCard({merchant, hasIncome}: {merchant: MerchantGroup; hasIncome: boolean}) {
  const [interval, setInterval] = useState<CashFlowInterval>('month');
  const asOf = useLocalDate();
  const {from, to} = latestWindow(interval, asOf);
  const {periods, isPending, isError, error, refetch} = useGetMerchantPeriods(
    merchant.id,
    interval,
    from,
    to,
    asOf,
  );
  const accepted = useFiguresCurrencyAccepted();
  const loaded =
    periods?.interval === interval && accepted(periods.baseCurrency) ? periods : undefined;
  const shown = loaded?.periods ?? [];
  const hasActivity = shown.some((period) => period.count > 0);

  const spendingChart = () => {
    if (isError && !loaded) {
      return (
        <LoadErrorState
          size='section'
          title="Couldn't load spending over time"
          error={error}
          onRetry={refetch}
        />
      );
    }
    if (isPending || !loaded) {
      return (
        <Skeleton className='h-62 rounded-lg' role='img' aria-label='Loading spending over time' />
      );
    }
    if (!hasActivity) {
      return (
        <p className='px-1 text-body-small text-muted-foreground'>
          Nothing in the last {shown.length} {interval}s.
        </p>
      );
    }
    return (
      <div className='rounded-lg border bg-card px-2 pt-3 pb-2'>
        <PeriodsChart
          periods={shown}
          interval={interval}
          currency={loaded.baseCurrency}
          showReceived={hasIncome}
        />
      </div>
    );
  };
  return (
    <section className='grid min-w-0 grid-cols-1 gap-2' aria-label='Spending over time'>
      <div className='px-1'>
        <ChartCardHeader
          title='Over time'
          interval={interval}
          onIntervalChange={setInterval}
          toggleLabel='Group spending by'
        />
      </div>
      {spendingChart()}
    </section>
  );
}

function periodLabel(period: MerchantGroupPeriod, interval: CashFlowInterval) {
  const start = parseCalendarDate(period.start);
  if (interval === 'year') return period.start.slice(0, 4);
  if (interval === 'month') return format(start, 'MMM yyyy');
  return `Week of ${format(start, 'd MMM yyyy')}`;
}

function PeriodsChart({
  periods,
  interval,
  currency,
  showReceived,
}: {
  periods: MerchantGroupPeriod[];
  interval: CashFlowInterval;
  currency: string | null;
  showReceived: boolean;
}) {
  const isMobile = useIsMobile();
  const shown = interval === 'week' && isMobile ? periods.slice(-13) : periods;
  const axis = axisFormatter(currency);
  const money = (value: string | number) =>
    interval === 'year' ? formatWholeMoney(value, currency) : formatMoney(value, currency);
  const ticks = axisTicks(
    0,
    Math.max(
      0,
      ...shown.flatMap((period) => [
        toCents(period.spent),
        showReceived ? toCents(period.received) : 0,
      ]),
    ),
  );
  const data = shown.map((period) => ({
    start: period.start,
    spent: Math.max(0, Number(period.spent)),
    received: Number(period.received),
  }));
  const tickLabel = (start: string) =>
    interval === 'year'
      ? start.slice(0, 4)
      : format(parseCalendarDate(start), interval === 'month' ? 'MMM' : 'd MMM');

  return (
    <div>
      <ChartContainer
        className='aspect-auto h-56 w-full'
        config={{
          spent: {color: 'var(--color-chart-primary)'},
          received: {color: 'var(--color-chart-secondary)'},
        }}
        role='img'
        aria-label={`Spending per ${interval}, ${periodLabel(shown[0], interval)} to ${periodLabel(shown[shown.length - 1], interval)}. The table below lists every bar.`}
      >
        <BarChart data={data} margin={{left: 0, right: 12, top: 8, bottom: 0}} barGap={1}>
          <CartesianGrid vertical={false} stroke='var(--color-border)' />
          <XAxis
            dataKey='start'
            tickLine={false}
            axisLine={false}
            interval='preserveStartEnd'
            minTickGap={16}
            tickFormatter={tickLabel}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={44}
            domain={[0, ticks[ticks.length - 1]]}
            ticks={ticks}
            interval={0}
            tick={{className: 'numeric'}}
            tickFormatter={(value: number) => axis.format(value)}
          />
          <ChartTooltip
            cursor={{fill: 'var(--color-foreground)', fillOpacity: 0.04}}
            content={({active, label}) => {
              const period = shown.find((item) => item.start === label);
              if (!active || !period) return null;
              return (
                <div className='grid min-w-40 gap-1 rounded-md border bg-card p-2.5 text-body-small shadow-sm'>
                  <p className='font-semibold'>
                    {periodLabel(period, interval)}
                    {!period.complete && (
                      <span className='font-normal text-muted-foreground'> · so far</span>
                    )}
                  </p>
                  <p className='flex justify-between gap-4'>
                    <span className='text-muted-foreground'>Spent</span>
                    <span className='numeric'>{money(period.spent)}</span>
                  </p>
                  {showReceived && (
                    <p className='flex justify-between gap-4'>
                      <span className='text-muted-foreground'>Received</span>
                      <span className='numeric'>{money(period.received)}</span>
                    </p>
                  )}
                  <p className='text-muted-foreground'>{countLabel(period.count, 'transaction')}</p>
                </div>
              );
            }}
          />
          {showReceived && (
            <Bar
              dataKey='received'
              fill='var(--color-received)'
              maxBarSize={48}
              isAnimationActive={false}
            >
              {shown.map((period) => (
                <Cell key={period.start} fillOpacity={period.complete ? 1 : 0.5} />
              ))}
            </Bar>
          )}
          <Bar dataKey='spent' fill='var(--color-spent)' maxBarSize={48} isAnimationActive={false}>
            {shown.map((period) => (
              <Cell key={period.start} fillOpacity={period.complete ? 1 : 0.5} />
            ))}
          </Bar>
        </BarChart>
      </ChartContainer>
      <ScrollArea
        type='auto'
        className='sr-only focus-within:not-sr-only focus-within:mt-4 focus-within:max-w-full focus-within:pb-2'
      >
        <table
          aria-label={`Spending per ${interval}`}
          className='w-full text-right text-body [&_td]:px-2 [&_td]:py-1 [&_td]:numeric [&_th]:px-2 [&_th]:py-2'
        >
          <thead>
            <tr>
              <th className='text-left'>Period</th>
              <th>Spent</th>
              {showReceived && <th>Received</th>}
              <th>Transactions</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((period) => (
              <tr key={period.start}>
                <td className='text-left'>{periodLabel(period, interval)}</td>
                <td>{money(period.spent)}</td>
                {showReceived && <td>{money(period.received)}</td>}
                <td>{period.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ScrollBar orientation='horizontal' />
      </ScrollArea>
    </div>
  );
}

function Transactions({
  merchant,
  keepListView,
  currentTransactionId,
}: {
  merchant: MerchantGroup;
  keepListView: boolean;
  currentTransactionId?: string;
}) {
  const query = useGetMerchantTransactions(merchant.id);
  const {data, isPending, error, refetch} = query;
  const transactions = data?.pages.flatMap((page) => page.transactions) ?? [];
  const total = data?.pages[data.pages.length - 1].total ?? merchant.count;

  const transactionList = () => {
    if (isPending) {
      return (
        <ul
          role='status'
          aria-label='Loading transactions'
          className='divide-y overflow-hidden rounded-lg border bg-card'
        >
          <TileRowsSkeleton count={3} />
        </ul>
      );
    }
    if (!data) {
      return (
        <LoadErrorState
          size='section'
          title="Couldn't load transactions"
          error={error}
          onRetry={refetch}
        />
      );
    }
    return (
      <>
        <ul
          aria-label={`Transactions with ${merchant.name}`}
          className='divide-y overflow-hidden rounded-lg border bg-card'
        >
          {transactions.map((transaction) => (
            <li key={transaction.id}>
              <TransactionListRow
                transaction={transaction}
                current={transaction.id === currentTransactionId}
                flush
                link={
                  keepListView
                    ? {
                        to: '/transactions',
                        search: (prev) => ({...prev, transactionId: transaction.id}),
                        state: (prev) => ({transactionOpenedAt: prev.transactionOpenedAt}),
                      }
                    : {
                        to: '/transactions',
                        search: {merchantGroup: merchant.id, transactionId: transaction.id},
                      }
                }
              />
            </li>
          ))}
        </ul>
        <LoadMore query={query} />
      </>
    );
  };
  return (
    <section className='grid grid-cols-1 gap-2' aria-label='Transactions'>
      <header className='flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pl-1'>
        <h2 className='text-card-title'>{countLabel(total, 'transaction')}</h2>
        <TextAction asChild className='-mr-2'>
          <Link to='/transactions' search={{merchantGroup: merchant.id}}>
            Open in Transactions
          </Link>
        </TextAction>
      </header>
      {transactionList()}
    </section>
  );
}
