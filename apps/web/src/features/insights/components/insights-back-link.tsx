import type {ReactNode} from 'react';

import {SubPageBackLink} from '@/components/shared/layout/sub-page-back-link';

import type {InsightsSubPageSearch} from '../types/insights-search';
import {insightsSearch} from '../utils/insights-links';

export function InsightsBackLink({
  search,
  title,
  centre,
}: {
  search: InsightsSubPageSearch;
  title?: string;
  centre?: ReactNode;
}) {
  return (
    <SubPageBackLink
      back={{to: '/insights', search: insightsSearch(search), label: 'Insights'}}
      title={title}
      centre={centre}
    />
  );
}
