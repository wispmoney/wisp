import {SubPageBackLink} from '@/components/shared/layout/sub-page-back-link';
import {useMonthStartDay} from '@/hooks/use-month-start-day';

import type {TrendsSubPageSearch} from '../types/trends-search';
import {trendsSearch} from '../utils/trends-links';

export function TrendsBackLink({search, title}: {search: TrendsSubPageSearch; title?: string}) {
  const startDay = useMonthStartDay();
  return (
    <SubPageBackLink
      back={{to: '/trends', search: trendsSearch(search, startDay), label: 'Trends'}}
      title={title}
    />
  );
}
