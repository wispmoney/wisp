import {type ComponentProps, useLayoutEffect, useRef, useState} from 'react';

import {PageSection} from '@/components/shared/page-section';
import {LoadErrorState} from '@/components/shared/state-message';
import {LoadingLabel} from '@/features/dashboard/components/loading';
import {formatMonth} from '@/features/dashboard/utils/month';

import {useMoneyFlow} from '../api/use-money-flow';
import type {InsightsSearch} from '../types/insights-search';
import {insightsRows, rememberInsightsRows} from '../utils/remembered-rows';
import {type SpendingPeriod, shiftPeriod} from '../utils/spending-period';
import {MoneyFlowPlaceholder, MoneyFlowView} from './money-flow';

const titled = (label: string) => `Where your money went · ${label}`;

/** A complete period's money flow; any other shows the last complete one before it and says why. */
export function MoneyFlowSection({
  period,
  drawn,
  failure,
  covered,
  compare,
  today,
}: {
  period: SpendingPeriod;
  /** Undefined until the history says which period is complete, null when none is. */
  drawn: SpendingPeriod | null | undefined;
  /** The history could not be read. */
  failure: {error: Error | null; retry: () => unknown} | undefined;
  /** Whether the data reaches the period at all. */
  covered: boolean;
  compare: InsightsSearch['compare'];
  today: string;
}) {
  const month = period.interval === 'month';
  if (failure && drawn === undefined)
    return (
      <PageSection title='Where your money went'>
        <FlowFailed error={failure.error} onRetry={failure.retry} />
      </PageSection>
    );
  const why = () => {
    if (period.running)
      return `${month ? formatMonth(period.at, 'MMMM') : period.at} appears once it ends`;
    if (drawn === undefined || drawn?.at === period.at) return null;
    return covered
      ? `Your data covers only part of ${period.label}`
      : `You have no data for ${period.label}`;
  };
  const text = why();
  if (drawn === null)
    return (
      <PageSection title='Where your money went'>
        {text && <p className='pt-2 text-body-small text-muted-foreground'>{text}.</p>}
      </PageSection>
    );
  const before = period.running ? shiftPeriod(period, -1) : period.at;
  return (
    <PageSection
      title={titled(drawn?.label ?? (month ? formatMonth(before) : before))}
      aside={text ?? undefined}
      wrap
    >
      {drawn ? (
        <DrawnFlow key={drawn.at} period={drawn} compare={compare} today={today} />
      ) : (
        <Loading />
      )}
    </PageSection>
  );
}

function FlowFailed(failure: Pick<ComponentProps<typeof LoadErrorState>, 'error' | 'onRetry'>) {
  return <LoadErrorState size='section' title="Couldn't load where your money went" {...failure} />;
}

function DrawnFlow({
  period,
  compare,
  today,
}: {
  period: SpendingPeriod;
  compare: InsightsSearch['compare'];
  today: string;
}) {
  const {flow, currency, isError, error, refetch} = useMoneyFlow(period, today);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (flow && ref.current)
      rememberInsightsRows({moneyFlow: Math.round(ref.current.getBoundingClientRect().height)});
  }, [flow]);
  if (isError) return <FlowFailed error={error} onRetry={refetch} />;
  if (flow === undefined) return <Loading />;
  if (flow === null)
    return (
      <p className='pt-3 text-body-small text-muted-foreground'>
        Nothing came in or went out in this period.
      </p>
    );
  return (
    <div ref={ref} className='pt-4'>
      <MoneyFlowView flow={flow} currency={currency} period={period} compare={compare} />
    </div>
  );
}

/** As tall as this device last drew it, so nothing under it moves. */
function Loading() {
  const [height] = useState(() => insightsRows().moneyFlow);
  return (
    <div aria-busy='true' className='overflow-hidden pt-4' style={{height}}>
      <LoadingLabel>Loading where your money went</LoadingLabel>
      <MoneyFlowPlaceholder />
    </div>
  );
}
