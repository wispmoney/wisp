import {useEffect, useState} from 'react';

import {useGetTags} from '@/features/banking/api/use-notes-and-tags';

import type {TrendsSearch} from '../types/trends-search';
import {hasTrendsRows, rememberTrendsRows, trendsRows} from '../utils/remembered-rows';

export type Grouping = 'category' | 'merchant' | 'tag';

export function useGrouping(asked: TrendsSearch['by'], isVisitInTime: boolean) {
  const {tags, isFetched} = useGetTags();
  const [remembered] = useState(() =>
    hasTrendsRows(['tags']) ? trendsRows().tags > 0 : undefined,
  );
  const count = tags?.length;
  useEffect(() => {
    if (count !== undefined) rememberTrendsRows({tags: count});
  }, [count]);
  const isAnswered = count !== undefined || isFetched;
  const unanswered = isFetched || remembered;
  const found = count === undefined ? unanswered : count > 0;
  const isKnown = found !== undefined || !isVisitInTime;
  const offersTags = found ?? asked === 'tag';
  const by: Grouping = asked === 'tag' && !offersTags ? 'category' : (asked ?? 'category');
  const isByKnown = isKnown || asked !== 'tag';
  return {
    by,
    offersTags,
    isKnown,
    isByKnown,
    isByFinal: asked !== 'tag' || isAnswered,
    sectionName: isByKnown ? `By ${by}` : 'Your spending',
  };
}
