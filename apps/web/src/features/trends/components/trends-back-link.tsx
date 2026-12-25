import {SubPageBackLink} from '@/components/shared/layout/sub-page-back-link';

import type {TrendsSubPageSearch} from '../types/trends-search';
import {trendsSearch} from '../utils/trends-links';

export function TrendsBackLink({search, title}: {search: TrendsSubPageSearch; title?: string}) {
  return (
    <SubPageBackLink
      back={{to: '/trends', search: trendsSearch(search), label: 'Trends'}}
      title={title}
    />
  );
}
