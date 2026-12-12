import {useLayoutEffect, useRef, useState} from 'react';

import {PageSection} from '@/components/shared/page-section';
import {LoadErrorState} from '@/components/shared/state-message';
import {LoadingLabel} from '@/features/dashboard/components/loading';
import {formatMonth} from '@/features/dashboard/utils/month';

import {useMoneyFlow} from '../api/use-money-flow';
import type {InsightsSearch} from '../types/insights-search';
import {insightsRows, rememberInsightsRows} from '../utils/remembered-rows';
import {type SpendingPeriod, shiftPeriod} from '../utils/spending-period';
import {MoneyFlowPlaceholder, MoneyFlowView} from './money-flow';

const titled = (label: string) => `Where the money went · ${label}`;

/** An ended period's money flow; a running one shows the last complete period and says when its own turn comes. */
export function MoneyFlowSection({
  period,
  drawn,
  compare,
  today,
}: {
  period: SpendingPeriod;
  /** Undefined until the history says which period is complete, null when none is. */
  drawn: SpendingPeriod | null | undefined;
  compare: InsightsSearch['compare'];
  today: string;
}) {
  const month = period.interval === 'month';
  const note = period.running && (
    <p className='pt-2 text-body-small text-muted-foreground'>
      {month ? formatMonth(period.at, 'MMMM') : period.at} shows once it ends.
    </p>
  );
  if (drawn === null) return <PageSection title='Where the money went'>{note}</PageSection>;
  const before = shiftPeriod(period, -1);
  return (
    <PageSection title={titled(drawn?.label ?? (month ? formatMonth(before) : before))}>
      {note}
      {drawn ? (
        <DrawnFlow key={drawn.at} period={drawn} compare={compare} today={today} />
      ) : (
        <Loading />
      )}
    </PageSection>
  );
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
  if (isError)
    return (
      <LoadErrorState
        size='section'
        title="Couldn't load where the money went"
        error={error}
        onRetry={refetch}
      />
    );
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
      <LoadingLabel>Loading where the money went</LoadingLabel>
      <MoneyFlowPlaceholder />
    </div>
  );
}
