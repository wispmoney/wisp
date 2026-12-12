import {useRouter} from '@tanstack/react-router';
import type {ReactNode} from 'react';

import {BandMessage} from '@/components/shared/band-message';
import {LoadErrorState} from '@/components/shared/state-message';
import {Card} from '@/components/ui/card';
import {formatMonth} from '@/features/dashboard/utils/month';

import {useBalanceLine} from '../api/use-balance-line';
import {useInsightsHistory} from '../api/use-insights-history';
import {buildMoneyFlow} from '../utils/money-flow';
import {flowTotals, sliceMonths, sumParts} from '../utils/period-figures';
import type {SpendingPeriod} from '../utils/spending-period';
import {BalanceHistoryCard} from './balance-history-card';
import {CashFlowCard, type FlowBar} from './cash-flow-card';
import {MoneyFlowView} from './money-flow';

export function CashFlowTab({
  period,
  today,
  onPick,
}: {
  period: SpendingPeriod;
  today: string;
  onPick: (month: string) => void;
}) {
  const history = useInsightsHistory(today);
  const {overview, breakdowns} = history;
  const router = useRouter();
  const from = period.start.slice(0, 7);
  const to = (period.end < today ? period.end : today).slice(0, 7);
  const months = overview ? sliceMonths(overview.months, from, to) : null;
  const figures = months && flowTotals(months);
  const currency = overview?.currency ?? null;
  const balanceLine = useBalanceLine({
    months,
    historyPlaceholder: history.isPlaceholderData,
    range: {from: period.start, to: period.end < today ? period.end : today},
    byDay: period.interval === 'month',
    today,
    currency,
  });
  if (history.isError)
    return (
      <LoadErrorState
        title="Couldn't load your history"
        error={history.error}
        onRetry={history.refetch}
      />
    );
  if (overview?.months.length === 0)
    return (
      <BandMessage title='No history yet'>
        Your cash flow appears here once the first transactions have synced.
      </BandMessage>
    );

  const bars =
    months?.map((point): FlowBar => ({
      key: point.month,
      tick: formatMonth(point.month, 'MMM'),
      name: formatMonth(point.month),
      income: point.income,
      spending: point.spending,
      complete: point.complete,
      href: router.buildLocation({
        to: '/insights',
        search: {tab: 'cash', period: point.month},
      }).href,
      onOpen: () => onPick(point.month),
    })) ?? null;
  const flow =
    figures && breakdowns
      ? buildMoneyFlow({
          income: figures.income,
          spending: figures.spending,
          sources: sumParts(breakdowns.sources, from, to),
          categories: sumParts(breakdowns.categories, from, to),
        })
      : undefined;
  const moneyFlow = () => {
    if (flow === undefined && history.breakdownsError)
      return (
        <LoadErrorState
          size='section'
          title="Couldn't load where the money went"
          error={history.breakdownsError}
          onRetry={history.refetchBreakdowns}
        />
      );
    if (flow === undefined)
      return <div aria-hidden='true' className='h-60 animate-pulse rounded-md bg-muted' />;
    if (flow === null)
      return (
        <p className='text-body-small text-muted-foreground'>
          Nothing came in or went out in this period.
        </p>
      );
    return <MoneyFlowView flow={flow} currency={currency} />;
  };
  return (
    <div className='grid min-w-0 grid-cols-1 gap-3'>
      <CashFlowCard figures={figures} currency={currency} bars={bars} />
      <BalanceHistoryCard
        points={balanceLine.points}
        unit={balanceLine.unit}
        currency={currency}
        error={balanceLine.isError ? balanceLine.error : undefined}
        onRetry={balanceLine.refetch}
        onPick={onPick}
      />
      <MoneyFlowCard loaded={flow !== undefined}>{moneyFlow()}</MoneyFlowCard>
    </div>
  );
}

function MoneyFlowCard({loaded, children}: {loaded: boolean; children: ReactNode}) {
  return (
    <Card
      role='region'
      aria-label='Where the money went'
      aria-busy={!loaded || undefined}
      className='grid min-w-0 gap-4 p-4'
    >
      <h2 className='text-card-title'>Where the money went</h2>
      {children}
    </Card>
  );
}
