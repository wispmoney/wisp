import {History} from 'lucide-react';

import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Card} from '@/components/ui/card';
import {BalanceChart, BalanceChartSkeleton} from '@/features/dashboard/components/balance-chart';
import type {BalancePoint} from '@/features/dashboard/utils/overview';

export function BalanceHistoryCard({
  points,
  unit,
  currency,
  error,
  onRetry,
  onPick,
}: {
  points: BalancePoint[] | null;
  unit: 'month' | 'day';
  currency: string | null;
  error?: unknown;
  onRetry: () => unknown;
  onPick: (month: string) => void;
}) {
  const balanceChart = () => {
    if (points === null) {
      return (
        <BalanceChartSkeleton>
          {error ? (
            <LoadErrorState
              size='section'
              title="Couldn't load the balance"
              error={error}
              onRetry={onRetry}
            />
          ) : undefined}
        </BalanceChartSkeleton>
      );
    }
    if (points.length === 0) {
      return (
        <BalanceChartSkeleton>
          <StateMessage
            size='section'
            icon={History}
            title='No total balance for this period'
            description='Balances add up only for shown accounts, in your main currency.'
          />
        </BalanceChartSkeleton>
      );
    }
    return (
      <div className='flex'>
        <BalanceChart points={points} unit={unit} currency={currency} onPick={onPick} />
      </div>
    );
  };
  return (
    <Card
      role='region'
      aria-label='Balance over time'
      aria-busy={(points === null && !error) || undefined}
      className='grid min-w-0 gap-4 p-4'
    >
      <h2 className='text-card-title'>Balance over time</h2>
      {balanceChart()}
    </Card>
  );
}
