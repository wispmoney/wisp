import type {ComponentProps} from 'react';

import {Outline} from '@/components/shared/outline';
import type {OutlineLook} from '@/components/shared/use-outline';

import {useCategories} from '../api/report-reads';
import {PeriodReport} from './period-report';

type ReportProps = Omit<ComponentProps<typeof PeriodReport>, 'categories'>;

export function TrendsOutline({look, ...report}: ReportProps & {look: OutlineLook}) {
  return (
    <Outline look={look}>
      <UnansweredReport {...report} />
    </Outline>
  );
}

function UnansweredReport(report: ReportProps) {
  const categories = useCategories(report.calendar.today, report.choice);
  return <PeriodReport {...report} categories={categories} />;
}
