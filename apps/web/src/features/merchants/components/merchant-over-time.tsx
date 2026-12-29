import type {MerchantGroup} from '@wisp/contracts';
import {useRef} from 'react';

import {LoadingBars} from '@/components/charts/bars-frame';
import {ChartStage} from '@/components/charts/chart-stage';
import {EmptyChart} from '@/components/charts/empty-chart';
import {BarsTable, PeriodBars} from '@/components/charts/period-bars';
import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {WordBone} from '@/components/core/line-bone';
import {PropertyGroup} from '@/components/core/property-row';
import {Tabs, TabsBone} from '@/components/core/tabs';
import {useWide} from '@/components/core/use-wide';
import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {usePinRelease} from '@/hooks/use-chart-touch';

import type {MerchantPeriodsRead} from '../hooks/use-merchant-periods';
import {type MerchantInterval, SPENT, periodSeries, periodsShown} from '../utils/merchant-periods';

const INTERVALS = [
  {value: 'week', label: 'Week'},
  {value: 'month', label: 'Month'},
  {value: 'year', label: 'Year'},
];

const LINK_LABEL = 'Show transactions';

const drawingOf = (merchant: MerchantGroup, {interval}: MerchantPeriodsRead) => ({
  by: interval,
  series: periodSeries(merchant),
  currency: merchant.baseCurrency,
  linkLabel: LINK_LABEL,
});

function captionOf({interval, bars = []}: MerchantPeriodsRead) {
  const [first, last] = [bars[0], bars[bars.length - 1]];
  return first && last ? `By ${interval}, ${first.name} to ${last.name}` : `By ${interval}`;
}

export function MerchantOverTime({
  merchant,
  periods,
  onTable,
}: {
  merchant: MerchantGroup;
  periods: MerchantPeriodsRead;
  onTable?: () => void;
}) {
  const {interval, count, bars, failure, isEmpty, at, isPicked, pick, point, change} = periods;
  const drawing = drawingOf(merchant, periods);
  const chart = useRef<HTMLDivElement>(null);
  const release = () => pick(null);
  usePinRelease(isPicked, chart, release);
  const {lastCountedDate} = merchant;
  const instead = () => {
    if (failure)
      return <FailedLoad titleAs='h3' title="Couldn't load spending over time" failure={failure} />;
    if (!isEmpty) return undefined;
    return (
      <EmptyChart
        size='section'
        title={`No payments in the last ${count} ${interval}s`}
        detail={
          lastCountedDate &&
          `The last one was on ${formatBankTransactionCompactDate(lastCountedDate)}.`
        }
        step={
          interval !== 'year' && (
            <Button variant='text' onClick={() => change('year')}>
              Show by year
            </Button>
          )
        }
      />
    );
  };
  return (
    <PropertyGroup title='Over time'>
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
              isPicked={isPicked}
              onPick={pick}
              onPoint={point}
              label={captionOf(periods)}
              onTable={onTable}
            />
          )}
        </ChartStage>
      </div>
    </PropertyGroup>
  );
}

export function OverTimeBones({
  interval,
  currency,
}: {
  interval: MerchantInterval;
  currency: string;
}) {
  const wide = useWide();
  return (
    <PropertyGroup title={<WordBone className='w-20' />}>
      <div className='pb-2.5'>
        <TabsBone />
      </div>
      <LoadingBars
        isGrey
        by={interval}
        count={periodsShown(interval, wide)}
        series={[SPENT]}
        currency={currency}
        linkLabel={LINK_LABEL}
      />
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
