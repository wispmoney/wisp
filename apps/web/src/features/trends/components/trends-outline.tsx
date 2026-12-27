import type {ComponentProps} from 'react';

import {Outline} from '@/components/shared/outline';
import type {OutlineLook} from '@/components/shared/use-outline';
import {isArriving} from '@/features/banking/utils/first-fetch';

import {useCategories} from '../api/report-reads';
import type {TrendsState} from '../hooks/use-trends-state';
import {PeriodReport} from './period-report';
import {TrendsMessage} from './trends-message';

type ReportProps = Omit<ComponentProps<typeof PeriodReport>, 'categories'>;

const lookOf = (state: TrendsState): OutlineLook =>
  state.is === 'recalculating' || (state.is === 'fetching' && state.connections.some(isArriving))
    ? 'sweep'
    : 'still';

export function TrendsOutline({state, ...report}: ReportProps & {state: TrendsState}) {
  return (
    <div className='flex flex-col gap-8 pt-2'>
      <TrendsMessage state={state} />
      <Outline look={lookOf(state)}>
        <UnansweredReport {...report} />
      </Outline>
    </div>
  );
}

function UnansweredReport(report: ReportProps) {
  const categories = useCategories(report.calendar.today, report.choice);
  return <PeriodReport {...report} categories={categories} />;
}
