import type {MerchantGroup} from '@wisp/contracts';
import {useRef} from 'react';

import {LoadingBars} from '@/components/charts/bars-frame';
import {ChartStage} from '@/components/charts/chart-stage';
import {BarsTable, PeriodBars} from '@/components/charts/period-bars';
import {FailedLoad} from '@/components/core/failed-load';
import {PropertyGroup} from '@/components/core/property-row';
import {Tabs} from '@/components/core/tabs';
import {usePinRelease} from '@/hooks/use-chart-touch';

import type {MerchantPeriodsRead} from '../hooks/use-merchant-periods';
import {type MerchantInterval, periodSeries} from '../utils/merchant-periods';

const INTERVALS = [
  {value: 'week', label: 'Week'},
  {value: 'month', label: 'Month'},
  {value: 'year', label: 'Year'},
];

const drawingOf = (merchant: MerchantGroup, {interval}: MerchantPeriodsRead) => ({
  by: interval,
  series: periodSeries(merchant),
  currency: merchant.baseCurrency,
  linkLabel: 'Show transactions',
});

const captionOf = ({interval, bars = []}: MerchantPeriodsRead) =>
  bars.length === 0
    ? `By ${interval}`
    : `By ${interval}, ${bars[0].name} to ${bars[bars.length - 1].name}`;

export function MerchantOverTime({
  merchant,
  periods,
  onTable,
}: {
  merchant: MerchantGroup;
  periods: MerchantPeriodsRead;
  onTable?: () => void;
}) {
  const {interval, count, bars, failure, isEmpty, at, picked, pick, change} = periods;
  const drawing = drawingOf(merchant, periods);
  const chart = useRef<HTMLDivElement>(null);
  const release = () => pick(null);
  usePinRelease(picked !== undefined, chart, release);
  const instead = () => {
    if (failure)
      return <FailedLoad titleAs='h3' title="Couldn't load spending over time" failure={failure} />;
    if (!isEmpty) return undefined;
    return (
      <p className='py-3 text-detail text-ink-quiet'>
        Nothing in the last {count} {interval}s.
      </p>
    );
  };
  return (
    <PropertyGroup title='Over time' data-over-time=''>
      <div className='pb-2.5'>
        <Tabs
          label='Group by'
          value={interval}
          onValueChange={(next) => change(next as MerchantInterval)}
          items={INTERVALS}
        />
      </div>
      <div
        ref={chart}
        onBlur={({relatedTarget, currentTarget}) => {
          if (relatedTarget && !currentTarget.contains(relatedTarget)) release();
        }}
      >
        <ChartStage
          loading={<LoadingBars {...drawing} count={count} />}
          loadingLabel='Loading spending over time'
          instead={instead()}
        >
          {bars && (
            <PeriodBars
              {...drawing}
              bars={bars}
              at={at}
              isPicked={picked !== undefined}
              onPick={pick}
              label={captionOf(periods)}
              onTable={onTable}
            />
          )}
        </ChartStage>
      </div>
    </PropertyGroup>
  );
}

export function MerchantPeriodsTable({
  merchant,
  periods,
}: {
  merchant: MerchantGroup;
  periods: MerchantPeriodsRead;
}) {
  return (
    <BarsTable
      {...drawingOf(merchant, periods)}
      bars={periods.bars ?? []}
      caption={captionOf(periods)}
    />
  );
}
