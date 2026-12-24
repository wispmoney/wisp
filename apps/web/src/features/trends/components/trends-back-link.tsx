import {SubPageBackLink} from '@/components/shared/layout/sub-page-back-link';

import type {InsightsSubPageSearch} from '../types/insights-search';
import {insightsSearch} from '../utils/insights-links';

export function InsightsBackLink({search, title}: {search: InsightsSubPageSearch; title?: string}) {
  return (
    <SubPageBackLink
      back={{to: '/trends', search: insightsSearch(search), label: 'Trends'}}
      title={title}
    />
  );
}
