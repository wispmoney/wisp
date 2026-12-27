import {useNavigate} from '@tanstack/react-router';
import {type BankBalanceTrend, MAX_RANGE_PERIODS} from '@wisp/contracts';
import {addDays, addMonths, endOfMonth, format, parseISO} from 'date-fns';
import {useState} from 'react';

import {BalanceChart, BalanceChartSkeleton} from '@/components/charts/balance-chart';
import {TextAction} from '@/components/shared/text-action';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {useGetBankBalanceTrend} from '@/features/banking/api/use-get-bank-balance-trend';
import {shortDate} from '@/features/banking/utils/account-freshness';
import {periodDrill} from '@/features/banking/utils/drill-links';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useLocalDate} from '@/hooks/use-local-date';
import {cn} from '@/utils/cn';
import {signed, wholeCents} from '@/utils/format';
import {formatCurrency} from '@/utils/format-currency';
import {type BalancePoint, dayBalancePoints} from '@/utils/history';

import {accountBalancePoints} from '../utils/account-balance-points';
import {BALANCE_RANGES, type BalanceRange} from '../utils/balance-range';

export type ChartAccount = {id: string; currency: string};

const RANGE_LABELS: Record<BalanceRange, {label: string; name: string}> = {
  '3m': {label: '3M', name: '3 months'},
  '1y': {label: '1Y', name: '1 year'},
  all: {label: 'All', name: 'All time'},
};

function trendWindow(range: BalanceRange, today: string) {
  const date = parseISO(today);
  if (range === '3m')
    return {interval: 'day' as const, from: format(addDays(addMonths(date, -3), 1), 'yyyy-MM-dd')};
  const months = range === 'all' ? MAX_RANGE_PERIODS.month : 12;
  return {interval: 'month' as const, from: format(addMonths(date, 1 - months), 'yyyy-MM-01')};
}

function comparablePoints(trend: BankBalanceTrend) {
  const known = trend.periods.filter(({total}) => total !== null);
  const latest = known[known.length - 1];
  return dayBalancePoints({
    ...trend,
    periods: known.filter(({unknownBalances}) => unknownBalances === latest.unknownBalances),
  });
}

function useBalanceLine(range: BalanceRange, account?: ChartAccount, waiting = false) {
  const today = useLocalDate();
  const {interval, from} = trendWindow(range, today);
  const trend = useGetBankBalanceTrend(interval, from, today, today, {enabled: !waiting});
  const accepted = useFiguresCurrencyAccepted();
  const balanceTrend = trend.balanceTrend;
  const line = () => {
    if (!balanceTrend || balanceTrend.interval !== interval) return null;
    if (account) return accountBalancePoints(balanceTrend, account.id);
    return accepted(balanceTrend.baseCurrency) ? dayBalancePoints(balanceTrend) : null;
  };
  const points = line();
  return {
    points,
    compared: points && balanceTrend && !account ? comparablePoints(balanceTrend) : points,
    source: balanceTrend,
    unit: interval,
    currency: account ? account.currency : (balanceTrend?.baseCurrency ?? null),
    isError: trend.isError,
    today,
  };
}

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

export function useBalanceView({
  range,
  onRange,
  account,
  coveredThrough,
  waiting,
}: {
  range: BalanceRange;
  onRange: (range: BalanceRange) => void;
  account?: ChartAccount;
  coveredThrough?: string | null;
  waiting?: boolean;
}) {
  const {points, compared, source, unit, currency, isError, today} = useBalanceLine(
    range,
    account,
    waiting,
  );
  const drill = useDrill(today, account?.id);
  const [scrubbed, setScrubbed] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const [pinnedOn, setPinnedOn] = useState(source);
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
  const delta = compared && change(compared, currency, today);

  const note = (() => {
    if (shown) {
      const when = () => {
        if (knownThrough && shown.end > knownThrough.day)
          return `No data after ${knownThrough.label}`;
        const day = shortDate(shown.end, parseISO(today));
        if (shown.balance === null) return `No balance known for ${day}`;
        return shown.complete ? `On ${day}` : 'So far today';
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
    figures: (points ?? []).map((point) => exactFigure(point.balance, currency)),
    note,
    noteLoading: points === null && !isError,
    line,
    picker,
  };
}

const HEIGHT = 'min-h-36 sm:min-h-44';
