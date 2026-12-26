import type {RecurringSeries} from '@wisp/contracts';

import {BarsTable, type PeriodBar, PeriodBars} from '@/components/charts/period-bars';
import {formatBankTransactionDate} from '@/features/banking/utils/formatters';
import {toCents} from '@/utils/money';

import {type PaymentPoint, chartSummary, chartTitle} from '../utils/payment-points';

type ChartProps = {series: RecurringSeries; points: PaymentPoint[]};

const barsOf = (points: readonly PaymentPoint[]) =>
  points.map(({id, date, tick, cents}): PeriodBar => ({
    key: id,
    tick,
    name: formatBankTransactionDate(date),
    state: 'complete',
    values: [cents],
  }));

const drawingOf = ({direction, currency, typicalAmount}: RecurringSeries) => ({
  by: 'payment' as const,
  series: [
    direction === 'INCOME'
      ? ({label: 'Received', tone: 'in'} as const)
      : ({label: 'Paid', tone: 'out'} as const),
  ] as const,
  usual: {label: 'Usually', cents: toCents(typicalAmount)},
  currency,
});

export function PaymentChart({
  series,
  points,
  picked,
  onPick,
  onTable,
}: ChartProps & {
  picked: number | null;
  onPick: (index: number | null) => void;
  onTable: () => void;
}) {
  return (
    <PeriodBars
      {...drawingOf(series)}
      bars={barsOf(points)}
      at={picked ?? points.length - 1}
      isPicked={picked !== null}
      onPick={onPick}
      label={chartSummary(series, points)}
      onTable={onTable}
    />
  );
}

export function PaymentTable({series, points}: ChartProps) {
  return (
    <BarsTable {...drawingOf(series)} bars={barsOf(points)} caption={chartTitle(points.length)} />
  );
}
