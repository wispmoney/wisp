import type {RecurringSeries} from '@wisp/contracts';

import type {PeriodBar} from '@/components/charts/period-bar';
import {BarsTable, PeriodBars} from '@/components/charts/period-bars';
import {formatBankTransactionDate} from '@/features/banking/utils/formatters';

import {type PaymentPoint, chartSummary, chartTitle, drawingOf} from '../utils/payment-points';

type ChartProps = {series: RecurringSeries; points: PaymentPoint[]};

const barsOf = (points: readonly PaymentPoint[]) =>
  points.map(({id, date, tick, cents}): PeriodBar => ({
    key: id,
    tick,
    name: formatBankTransactionDate(date),
    state: 'complete',
    values: [cents],
  }));

export function PaymentChart({
  series,
  points,
  picked,
  onPick,
  onPoint,
  onTable,
}: ChartProps & {
  picked: number | null;
  onPick: (index: number | null) => void;
  onPoint: (index: number | null) => void;
  onTable: () => void;
}) {
  return (
    <PeriodBars
      {...drawingOf(series)}
      bars={barsOf(points)}
      at={picked ?? points.length - 1}
      isPicked={picked !== null}
      onPick={onPick}
      onPoint={onPoint}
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
