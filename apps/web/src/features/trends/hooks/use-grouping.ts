import {useEffect, useState} from 'react';

import {useGetTags} from '@/features/banking/api/use-notes-and-tags';

import type {TrendsSearch} from '../types/trends-search';
import {hasTrendsRows, rememberTrendsRows, trendsRows} from '../utils/remembered-rows';

export type Grouping = 'category' | 'merchant' | 'tag';

export function useGrouping(asked: TrendsSearch['by'], isVisitInTime: boolean) {
  const {tags, isError} = useGetTags();
  const [remembered] = useState(() =>
    hasTrendsRows(['tags']) ? trendsRows().tags > 0 : undefined,
  );
  const count = tags?.length;
  useEffect(() => {
    if (count !== undefined) rememberTrendsRows({tags: count});
  }, [count]);
  const offersTags = tags ? tags.length > 0 : remembered || isError || asked === 'tag';
  const by: Grouping = asked === 'tag' && !offersTags ? 'category' : (asked ?? 'category');
  const isKnown = offersTags || tags !== undefined || remembered !== undefined || !isVisitInTime;
  return {by, offersTags, isKnown};
}
