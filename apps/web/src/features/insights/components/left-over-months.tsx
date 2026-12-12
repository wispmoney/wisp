import {useMemo} from 'react';

import {PageSection} from '@/components/shared/page-section';
import {LoadErrorState} from '@/components/shared/state-message';
import {Bone, LoadingLabel} from '@/features/dashboard/components/loading';
import {signed} from '@/features/dashboard/utils/format';
import {shiftMonth} from '@/features/dashboard/utils/month';

import type {useCashFlowHistory} from '../api/use-cash-flow-history';
import type {InsightsSearch} from '../types/insights-search';
import {MONTHS_SHOWN, shownMonths, usualLeftOver} from '../utils/cash-flow-months';
import {type SpendingPeriod, insightsPeriod} from '../utils/spending-period';
import {LeftOverBars, MonthLabel, PLOT} from './left-over-bars';

const TITLE = 'Left over each month';

export function LeftOverMonths({
  cashFlow: {history, currency, isError, error, refetch},
  period,
  last,
  compare,
  today,
}: {
  cashFlow: ReturnType<typeof useCashFlowHistory>;
  period: SpendingPeriod;
  /** The last of the months shown. */
  last: string;
  compare: InsightsSearch['compare'];
  today: string;
}) {
  const months = useMemo(
    () => history && shownMonths(history, last, today),
    [history, last, today],
  );
  if (isError)
    return (
      <PageSection title={TITLE}>
        <LoadErrorState
          size='section'
          title="Couldn't load your cash flow"
          error={error}
          onRetry={refetch}
        />
      </PageSection>
    );
  if (!history || !months) return <LeftOverLoading last={last} />;
  const usual = usualLeftOver(history, last);
  return (
    <PageSection title={TITLE}>
      {usual !== null && (
        <p className='sr-only'>In a usual month, {signed(usual, currency)} is left over.</p>
      )}
      <LeftOverBars
        months={months}
        usual={usual}
        currency={currency}
        isChosen={(month) => month.startsWith(period.at)}
        searchOf={(month) => ({tab: 'cash', period: insightsPeriod(month, today), compare})}
      />
    </PageSection>
  );
}

const BONES = [34, 52, 41, 60, 28, 47, 55, 38, 63, 44, 50, 30];

function LeftOverLoading({last}: {last: string}) {
  return (
    <PageSection title={TITLE}>
      <div aria-busy='true' className='mt-4'>
        <LoadingLabel>Loading what was left over</LoadingLabel>
        <ol aria-hidden='true' className='flex'>
          {BONES.map((height, index) => (
            <li key={index} className='min-w-0 flex-1'>
              <span className={`flex items-end justify-center ${PLOT}`}>
                <span className='w-3/5 max-w-8' style={{height: `${height}%`}}>
                  <Bone className='h-full rounded-t-sm' />
                </span>
              </span>
              <MonthLabel month={shiftMonth(last, index + 1 - MONTHS_SHOWN)} />
            </li>
          ))}
        </ol>
      </div>
    </PageSection>
  );
}
