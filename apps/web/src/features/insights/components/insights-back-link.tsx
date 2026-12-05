import type {ReactNode} from 'react';

import {SubPageBackLink} from '@/components/shared/layout/sub-page-back-link';

import type {InsightsPeriodSearch} from '../types/insights-search';

export function InsightsBackLink({
  search,
  title,
  centre,
}: {
  search: InsightsPeriodSearch;
  title?: string;
  centre?: ReactNode;
}) {
  return (
    <SubPageBackLink
      back={{to: '/insights', search, label: 'Insights'}}
      title={title}
      centre={centre}
    />
  );
}
