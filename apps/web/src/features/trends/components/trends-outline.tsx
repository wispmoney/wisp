import type {ComponentProps} from 'react';

import {Outline} from '@/components/shared/outline';

import {useCategories} from '../api/report-reads';
import {PeriodReport} from './period-report';

type ReportProps = Omit<ComponentProps<typeof PeriodReport>, 'categories'>;

export function TrendsOutline(report: ReportProps) {
  return (
    <Outline>
      <UnansweredReport {...report} />
    </Outline>
  );
}

function UnansweredReport(report: ReportProps) {
  const categories = useCategories(report.calendar.today, report.choice);
  return <PeriodReport {...report} categories={categories} />;
}
