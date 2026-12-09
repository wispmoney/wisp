import {useNavigate} from '@tanstack/react-router';
import {MAX_RANGE_PERIODS} from '@wisp/contracts';
import {addDays, addMonths, endOfMonth, format, parseISO} from 'date-fns';
import {type ReactNode, useState} from 'react';

import {TextAction} from '@/components/shared/text-action';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {useGetBankBalanceTrend} from '@/features/dashboard/api/use-get-bank-balance-trend';
import {BalanceChart, BalanceChartSkeleton} from '@/features/dashboard/components/balance-chart';
import {periodDrill} from '@/features/dashboard/utils/drill-links';
import {signed, wholeCents} from '@/features/dashboard/utils/format';
import {type BalancePoint, dayBalancePoints} from '@/features/dashboard/utils/overview';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useLocalDate} from '@/hooks/use-local-date';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';

import {accountBalancePoints} from '../utils/account-balance-points';
import {shortDate} from '../utils/account-freshness';

/** An account's line runs in its own currency. */
type ChartAccount = {id: string; currency: string};

export const BALANCE_RANGES = ['3m', '1y', 'all'] as const;
export type BalanceRange = (typeof BALANCE_RANGES)[number];

const RANGE_LABELS: Record<BalanceRange, {label: string; name: string}> = {
  '3m': {label: '3M', name: '3 months'},
  '1y': {label: '1Y', name: '1 year'},
  all: {label: 'All', name: 'All time'},
};

/** The balance line's span and points: 3 months of day ends, 12 month ends, or every month end the API keeps. */
function trendWindow(range: BalanceRange, today: string) {
  const date = parseISO(today);
  if (range === '3m')
    return {interval: 'day' as const, from: format(addDays(addMonths(date, -3), 1), 'yyyy-MM-dd')};
  const months = range === 'all' ? MAX_RANGE_PERIODS.month : 12;
  return {interval: 'month' as const, from: format(addMonths(date, 1 - months), 'yyyy-MM-01')};
}

/** The range's balances, of every shown account or of one, in the reporting currency, from the first known one. */
function useBalanceLine(range: BalanceRange, account?: ChartAccount) {
  const today = useLocalDate();
  const {interval, from} = trendWindow(range, today);
  const trend = useGetBankBalanceTrend(interval, from, today, today);
  const accepted = useFiguresCurrencyAccepted();
  const balanceTrend = trend.balanceTrend;
  const line = () => {
    if (!balanceTrend || balanceTrend.interval !== interval) return null;
    // An account's own balances need no exchange rate; the total waits for the reporting currency.
    if (account) return accountBalancePoints(balanceTrend, account.id);
    return accepted(balanceTrend.baseCurrency) ? dayBalancePoints(balanceTrend) : null;
  };
  return {
    points: line(),
    source: balanceTrend,
    unit: interval,
    currency: account ? account.currency : (balanceTrend?.baseCurrency ?? null),
    isError: trend.isError,
    today,
  };
}

/** A day point opens its day's transactions; a month point its month's, up to today. */
function useDrill(today: string, accountId?: string) {
  const navigate = useNavigate();
  return (point: BalancePoint, unit: 'day' | 'month') => {
    const start = unit === 'day' ? point.end : `${point.month}-01`;
    const monthEnd = format(endOfMonth(parseISO(start)), 'yyyy-MM-dd');
    const end = unit === 'day' ? point.end : monthEnd;
    void navigate({
      to: '/transactions',
      search: {
        ...periodDrill(start, end < today ? end : today),
        ...(accountId && {bankAccountIds: [accountId]}),
      },
    });
  };
}

/** From the line's own first and last points, so it states what the line shows. */
function change(points: BalancePoint[], currency: string | null, today: string) {
  const known = points.filter((point) => point.balance !== null);
  if (known.length < 2) return null;
  const first = known[0];
  const last = known[known.length - 1];
  return {
    amount: signed(last.balance! - first.balance!, currency),
    since: shortDate(first.end, parseISO(today)),
  };
}

const exactFigure = (cents: number | null, currency: string | null) =>
  cents !== null && currency ? formatCurrency(cents / 100, currency) : wholeCents(cents, currency);

/**
 * A balance line with its range picker, whose pointed-at or pinned point takes over the headline figure and the line
 * under it. An imported account's line runs as known up to `coveredThrough`, its last covered day.
 */
export function useBalanceView({
  range,
  onRange,
  account,
  coveredThrough,
}: {
  range: BalanceRange;
  onRange: (range: BalanceRange) => void;
  account?: ChartAccount;
  coveredThrough?: string | null;
}) {
  const {points, source, unit, currency, isError, today} = useBalanceLine(range, account);
  const drill = useDrill(today, account?.id);
  const [scrubbed, setScrubbed] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const [pinnedOn, setPinnedOn] = useState(source);
  // A pin belongs to the balances it was made on; another range or changed balances drop it.
  if (pinnedOn !== source) {
    setPinnedOn(source);
    setPinned(null);
    setScrubbed(null);
  }
  const knownThrough = coveredThrough
    ? {day: coveredThrough, label: shortDate(coveredThrough, parseISO(today))}
    : undefined;
  const shownIndex = scrubbed ?? pinned;
  const shown = (shownIndex !== null && points?.[shownIndex]) || null;
  const delta = points && change(points, currency, today);

  const note = (() => {
    if (shown) {
      const when = () => {
        if (knownThrough && shown.end > knownThrough.day)
          return `No data after ${knownThrough.label}`;
        if (!shown.complete) return 'So far today';
        return `On ${shortDate(shown.end, parseISO(today))}`;
      };
      return (
        <>
          <span>{when()}</span>
          {pinned !== null && scrubbed === null && (
            <TextAction className='-my-1.5' onClick={() => drill(shown, unit)}>
              Open in Transactions
            </TextAction>
          )}
        </>
      );
    }
    if (!delta) return null;
    return (
      <span>
        <span className='numeric'>{delta.amount}</span> since {delta.since}
      </span>
    );
  })();

  const line = (() => {
    if (points === null)
      return isError ? null : <BalanceChartSkeleton className={cn('mt-4', HEIGHT)} />;
    // A line needs two points; the running period is one of them.
    if (points.filter((point) => point.balance !== null).length < 2) return null;
    return (
      <div className='mt-4 flex'>
        <BalanceChart
          points={points}
          unit={unit}
          currency={currency}
          className={HEIGHT}
          onPick={(_month, point) => drill(point, unit)}
          knownThrough={knownThrough}
          onScrub={setScrubbed}
          pinned={pinned}
          onPin={setPinned}
          subject={account ? 'Balance' : undefined}
        />
      </div>
    );
  })();

  const picker = (
    <ToggleGroup
      type='single'
      variant='segment'
      size='segment'
      value={range}
      onValueChange={(next) => {
        const picked = BALANCE_RANGES.find((value) => value === next);
        if (picked) onRange(picked);
      }}
      aria-label='Balance range'
      className='shrink-0'
    >
      {BALANCE_RANGES.map((value) => (
        <ToggleGroupItem key={value} value={value} aria-label={RANGE_LABELS[value].name}>
          {RANGE_LABELS[value].label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );

  return {
    shownFigure: shown ? exactFigure(shown.balance, currency) : null,
    /** Every figure the headline can show, so its size is chosen once for all of them. */
    figures: (points ?? []).map((point) => exactFigure(point.balance, currency)),
    note,
    line,
    picker,
  };
}

export const NOTE =
  'flex min-h-6 flex-wrap items-center gap-x-1 text-body-small text-muted-foreground';
export const longest = (texts: string[]) =>
  texts.reduce((widest, text) => (text.length > widest.length ? text : widest), '');

/** The account panel's balance line, with the headline it takes over while a point is shown. */
export function useAccountChart({
  account,
  coveredThrough,
  range,
  onRange,
}: {
  account: ChartAccount;
  coveredThrough?: string | null;
  range: BalanceRange;
  onRange: (range: BalanceRange) => void;
}) {
  const view = useBalanceView({range, onRange, account, coveredThrough});
  const chart: ReactNode = (
    <div>
      {/* The line under the note wraps rather than pushing the range picker off its row. */}
      <div className='flex items-start justify-between gap-3'>
        <p className={cn(NOTE, 'min-w-0 flex-1 self-center')} data-testid='balance-change'>
          {view.note}
        </p>
        {view.picker}
      </div>
      {view.line}
    </div>
  );
  return {figure: view.shownFigure, longest: longest(view.figures), chart};
}

const HEIGHT = 'min-h-36 sm:min-h-44';
