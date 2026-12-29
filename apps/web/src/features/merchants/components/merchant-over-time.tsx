import type {MerchantGroup} from '@wisp/contracts';
import {type FocusEvent, useRef} from 'react';

import {LoadingBars, TableButton} from '@/components/charts/bars-frame';
import {ChartStage} from '@/components/charts/chart-stage';
import {BarsTable, PeriodBars} from '@/components/charts/period-bars';
import {Button} from '@/components/core/button';
import {EmptyText} from '@/components/core/empty-text';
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

const TITLE = 'Over time';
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
  const {interval, count, bars, failure, hasNoPeriods, isEmpty, lastBefore} = periods;
  const {at, isPicked, pick, point, change} = periods;
  const drawing = drawingOf(merchant, periods);
  const chart = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLSpanElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const isPart = (target: Node) =>
    [chart, table].some(({current}) => current?.contains(target) ?? false);
  const release = () => pick(null);
  usePinRelease(isPicked, isPart, release);
  const releaseOnLeave = ({relatedTarget}: FocusEvent) => {
    if (relatedTarget && !isPart(relatedTarget) && !tabs.current?.contains(relatedTarget))
      release();
  };
  const empty = () => {
    if (failure) return undefined;
    if (hasNoPeriods) return <EmptyText title='No data yet' />;
    if (!isEmpty) return undefined;
    return (
      <EmptyText
        title={`No transactions ${lastBefore ? '' : 'to show '}in the last ${count} ${interval}s`}
        detail={
          lastBefore && `The last one was on ${formatBankTransactionCompactDate(lastBefore)}.`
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
  const words = empty();
  return (
    <PropertyGroup
      title={TITLE}
      action={
        <span ref={table} onBlur={releaseOnLeave}>
          <TableButton by={interval} onTable={bars?.length ? onTable : undefined} />
        </span>
      }
      showsAction={!failure && !words}
    >
      <div ref={tabs} onBlur={releaseOnLeave} className='pb-2.5'>
        <Tabs
          label='Group by'
          value={interval}
          onValueChange={(next) => change(next as MerchantInterval)}
          items={INTERVALS}
        />
      </div>
      <div ref={chart} onBlur={releaseOnLeave}>
        {words ?? (
          <ChartStage
            loading={<LoadingBars tableInHeading {...drawing} count={count} />}
            loadingLabel='Loading spending over time'
            instead={
              failure && (
                <FailedLoad
                  titleAs='h3'
                  title="Couldn't load spending over time"
                  failure={failure}
                />
              )
            }
          >
            {bars && (
              <PeriodBars
                tableInHeading
                {...drawing}
                bars={bars}
                at={at}
                isPicked={isPicked}
                onPick={pick}
                onPoint={point}
                label={captionOf(periods)}
              />
            )}
          </ChartStage>
        )}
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
    <PropertyGroup title={<WordBone words={TITLE} />} action={<TableButton isGrey by={interval} />}>
      <div className='pb-2.5'>
        <TabsBone />
      </div>
      <LoadingBars
        isGrey
        tableInHeading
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
