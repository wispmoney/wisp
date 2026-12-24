import {SubPageBackLink} from '@/components/shared/layout/sub-page-back-link';

import type {InsightsSubPageSearch} from '../types/trends-search';
import {insightsSearch} from '../utils/trends-links';

export function InsightsBackLink({search, title}: {search: InsightsSubPageSearch; title?: string}) {
  return (
    <SubPageBackLink
      back={{to: '/trends', search: insightsSearch(search), label: 'Trends'}}
      title={title}
    />
  );
}
