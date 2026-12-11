import {Link} from '@tanstack/react-router';
import type {CashFlowInterval, MerchantGroup, MerchantGroupPeriod} from '@wisp/contracts';
import {format} from 'date-fns';
import {ChevronRight, Store} from 'lucide-react';
import {useState} from 'react';

import {LoadMore} from '@/components/shared/load-more';
import {PanelCornerButton} from '@/components/shared/panel-corner-button';
import {
  PropertyHeader,
  PropertyList,
  PropertyRow,
  PropertyTitle,
} from '@/components/shared/property-list';
import {LoadErrorState} from '@/components/shared/state-message';
import {TextAction} from '@/components/shared/text-action';
import {ScrollArea, ScrollBar} from '@/components/ui/scroll-area';
import {Skeleton} from '@/components/ui/skeleton';
import {useListedTransactions} from '@/features/banking/api/use-listed-transactions';
import {TransactionListRow} from '@/features/banking/components/transaction-list-row';
import {
  formatBankTransactionCompactDate,
  formatBankTransactionDate,
} from '@/features/banking/utils/formatters';
import {IntervalToggle} from '@/features/dashboard/components/interval-toggle';
import {TileRowsSkeleton} from '@/features/dashboard/components/loading';
import {
  PanelBarChart,
  type PanelChartNote,
  PanelChartTitle,
} from '@/features/dashboard/components/panel-bar-chart';
import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import {formatMoney, formatWholeMoney, toCents} from '@/features/dashboard/utils/money';
import {formatMonth} from '@/features/dashboard/utils/month';
import {PANEL_CHART_HEIGHTS} from '@/features/dashboard/utils/panel-chart-heights';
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

  const facts: {label: string; value: string; className?: string}[] = [];
  if (merchant.averagePayment !== null)
    facts.push({label: 'Average', value: formatMoney(merchant.averagePayment, currency)});
  if (frequency) facts.push({label: 'How often', value: frequency});
  // A payee that only pays the owner has no payments to it: its dates are those of what came in.
  const [first, latest] = incomeOnly
    ? [merchant.firstDate, merchant.lastDate]
    : [merchant.firstPaymentDate, merchant.lastPaymentDate];
  if (first && first !== latest)
    facts.push({label: 'First payment', value: formatBankTransactionDate(first)});
  if (latest)
    facts.push({
      label: first === latest ? 'Paid on' : 'Latest payment',
      value: formatBankTransactionDate(latest),
    });
  if (toCents(merchant.refunded) > 0)
    facts.push({label: 'Refunded', value: formatMoney(merchant.refunded, currency)});
  if (hasIncome && !incomeOnly)
    facts.push({
      label: 'Received',
      value: `+${formatMoney(merchant.received, currency)}`,
      className: 'text-success',
    });
  if (excluded > 0)
    facts.push({
      label: 'Not in totals',
      value: `${countLabel(excluded, 'transaction')} without a converted amount`,
    });

  const total = incomeOnly
    ? `+${formatMoney(merchant.received, currency)}`
    : formatMoney(merchant.spent, currency);
  // A chart of one or two payments says nothing their list doesn't.
  const periods = usePeriodsChart(merchant, hasIncome, merchant.count >= 3);
  const shown = periods.shown;
  // The headline keeps one size while a bar takes it over.
  const widest = Math.max(total.length, periods.longest);

  return (
    <div className='@container relative grid grid-cols-1 gap-5'>
      <MerchantPanelButtons onBack={onBack} backLabel={backLabel} onClose={onClose} />
      <PropertyHeader
        kind={{icon: Store, label: 'Merchant'}}
        underBack={Boolean(onBack)}
        amount={shown?.figure ?? total}
        longAmount={widest > 12}
        amountTestId='merchant-total'
        amountClassName={cn((shown ? shown.received : incomeOnly) && 'text-success')}
        tile={<MerchantTile merchant={merchant} className='size-7' />}
        title={<PropertyTitle>{merchant.name}</PropertyTitle>}
        caption={
          <>
            {incomeOnly ? 'Received' : 'Spent'} across {countLabel(count, 'payment')}
            {since}
          </>
        }
      />

      <PropertyList>
        {facts.map((fact) => (
          <PropertyRow key={fact.label} label={fact.label} data-testid='merchant-fact'>
            <span className={fact.className}>{fact.value}</span>
          </PropertyRow>
        ))}
      </PropertyList>

      {merchant.variants.length > 1 && <StatementNames merchant={merchant} />}

      {periods.card}

      <Transactions
        merchant={merchant}
        keepListView={keepListView}
        currentTransactionId={currentTransactionId}
      />
    </div>
  );
}

/** The names a merchant goes by on statements, folded under its facts; the busiest first. */
function StatementNames({merchant}: {merchant: MerchantGroup}) {
  const [open, setOpen] = useState(false);
  const currency = merchant.baseCurrency;
  const names = [...merchant.variants].sort((a, b) => b.count - a.count);
  return (
    <section aria-label='Names on your statements' className='-mt-5'>
      <button
        type='button'
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls='merchant-statement-names'
        className='flex min-h-11 w-full items-center gap-1 border-b border-border/60 py-1.5 text-left text-body-small text-muted-foreground hover:text-foreground'
      >
        <ChevronRight
          aria-hidden='true'
          className={cn(
            'size-4 shrink-0 transition-transform motion-reduce:transition-none',
            open && 'rotate-90',
          )}
        />
        {names.length} names on your statements
      </button>
      {open && (
        <ul id='merchant-statement-names'>
          {names.map((name) => {
            const received = toCents(name.spent) === 0 && toCents(name.received) > 0;
            return (
              <li
                key={name.key}
                data-testid='merchant-statement-name'
                className='grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-b border-border/60 py-1.5'
              >
                <span className='grid min-w-0'>
                  <span className='truncate text-body' title={name.name}>
                    {name.name}
                  </span>
                  <span className='truncate text-body-small text-muted-foreground'>
                    {countLabel(name.count, 'payment')}
                    {name.lastDate && ` · last ${formatBankTransactionCompactDate(name.lastDate)}`}
                  </span>
                </span>
                <span
                  className={cn(
                    'text-right numeric text-body whitespace-nowrap',
                    received && 'text-success',
                  )}
                >
                  {received
                    ? `+${formatMoney(name.received, currency)}`
                    : formatMoney(name.spent, currency)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Back and Close in the corners where the transaction details keep their Close, so leaving moves nothing. */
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
        <PanelCornerButton
          action='back'
          place='inset'
          label={`Back to ${backLabel.toLowerCase()}`}
          onClick={onBack}
        />
      )}
      <PanelCornerButton action='close' place='inset' label={closeLabel} onClick={onClose} />
    </>
  );
}

/**
 * The merchant's spending per period, with the headline a bar takes over while it is inspected: its period's amount,
 * and the period in place of the caption.
 */
function usePeriodsChart(merchant: MerchantGroup, hasIncome: boolean, enabled: boolean) {
  const [interval, setInterval] = useState<CashFlowInterval>('month');
  const [inspected, setInspected] = useState<number | null>(null);
  const isMobile = useIsMobile();
  const asOf = useLocalDate();
  const {from, to} = latestWindow(interval, asOf);
  const {periods, isPending, isError, error, refetch} = useGetMerchantPeriods(
    merchant.id,
    interval,
    from,
    to,
    asOf,
    enabled,
  );
  const accepted = useFiguresCurrencyAccepted();
  const loaded =
    periods?.interval === interval && accepted(periods.baseCurrency) ? periods : undefined;
  const all = loaded?.periods ?? [];
  const shown = interval === 'week' && isMobile ? all.slice(-13) : all;
  const hasActivity = shown.some((period) => period.count > 0);
  const incomeOnly = receivesOnly(merchant);
  const currency = loaded?.baseCurrency ?? merchant.baseCurrency;
  const money = (value: string | number) =>
    interval === 'year' ? formatWholeMoney(value, currency) : formatMoney(value, currency);
  // A period with money in and nothing spent shows what came in, not nothing.
  const showsReceived = (period: MerchantGroupPeriod) =>
    incomeOnly || (toCents(period.spent) <= 0 && toCents(period.received) > 0);
  const figure = (period: MerchantGroupPeriod) =>
    showsReceived(period) ? `+${money(period.received)}` : money(period.spent);
  const period = inspected === null ? undefined : shown[inspected];
  const note = (period: MerchantGroupPeriod): PanelChartNote => {
    const when = `${periodLabel(period, interval)}${period.complete ? '' : ' so far'}`;
    if (showsReceived(period)) return {when};
    return toCents(period.received) > 0
      ? {when, amount: `+${money(period.received)} received`}
      : {when};
  };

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
        <Skeleton
          className={cn(PANEL_CHART_HEIGHTS.panel, 'rounded-lg')}
          role='img'
          aria-label='Loading spending over time'
        />
      );
    }
    if (!hasActivity) {
      return (
        <p className='text-body-small text-muted-foreground'>
          Nothing in the last {shown.length} {interval}s.
        </p>
      );
    }
    return (
      <PeriodsChart
        periods={shown}
        interval={interval}
        currency={loaded.baseCurrency}
        showReceived={hasIncome}
        money={money}
        onInspect={setInspected}
      />
    );
  };
  return {
    shown: period ? {figure: figure(period), received: showsReceived(period)} : null,
    longest: Math.max(0, ...shown.map((item) => figure(item).length)),
    card: enabled && (
      <section className='grid min-w-0 grid-cols-1 gap-3' aria-label='Spending over time'>
        <PanelChartTitle as='h2' title='Over time' note={period && note(period)}>
          <IntervalToggle
            value={interval}
            onChange={(next) => {
              setInspected(null);
              setInterval(next);
            }}
            label='Group spending by'
          />
        </PanelChartTitle>
        {spendingChart()}
      </section>
    ),
  };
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
  money,
  onInspect,
}: {
  periods: MerchantGroupPeriod[];
  interval: CashFlowInterval;
  currency: string | null;
  showReceived: boolean;
  money: (value: string | number) => string;
  onInspect: (index: number | null) => void;
}) {
  const tickLabel = (start: string) =>
    interval === 'year'
      ? start.slice(0, 4)
      : format(parseCalendarDate(start), interval === 'month' ? 'MMM' : 'd MMM');

  return (
    <div>
      <PanelBarChart
        rows={periods.map((period) => ({
          ...(showReceived ? {received: Number(period.received)} : {}),
          spent: Math.max(0, Number(period.spent)),
        }))}
        series={[
          ...(showReceived ? [{key: 'received', tone: 'in' as const}] : []),
          {key: 'spent', tone: 'out' as const},
        ]}
        currency={currency}
        label={`Spending per ${interval}, ${periodLabel(periods[0], interval)} to ${periodLabel(periods[periods.length - 1], interval)}. The table below lists every bar.`}
        xLabel={(index) => tickLabel(periods[index].start)}
        faded={(index) => !periods[index].complete}
        onInspect={onInspect}
      />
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
            {periods.map((period) => (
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
  const {listed: transactions, more} = useListedTransactions(query);
  const total = data?.pages[data.pages.length - 1].total ?? merchant.count;

  const transactionList = () => {
    if (isPending) {
      return (
        <ul role='status' aria-label='Loading transactions' className='-mx-3'>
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
        <ul aria-label={`Transactions with ${merchant.name}`} className='-mx-3'>
          {transactions.map((transaction) => (
            <li key={transaction.id}>
              <TransactionListRow
                transaction={transaction}
                current={transaction.id === currentTransactionId}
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
        <LoadMore query={more} />
      </>
    );
  };
  return (
    <section className='grid grid-cols-1 gap-1' aria-label='Transactions'>
      <header className='flex flex-wrap items-center justify-between gap-x-4 gap-y-2'>
        <h3 className='text-card-title'>{countLabel(total, 'transaction')}</h3>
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
