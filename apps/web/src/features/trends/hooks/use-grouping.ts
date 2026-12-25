import {useEffect, useState} from 'react';

import {useGetTags} from '@/features/banking/api/use-notes-and-tags';

import type {TrendsSearch} from '../types/trends-search';
import {rememberTrendsRows, trendsRows} from '../utils/remembered-rows';

export type Grouping = 'category' | 'merchant' | 'tag';

export function useGrouping(asked: TrendsSearch['by']) {
  const {tags, isError} = useGetTags();
  const [hadTags] = useState(() => trendsRows().tags > 0);
  const count = tags?.length;
  useEffect(() => {
    if (count !== undefined) rememberTrendsRows({tags: count});
  }, [count]);
  const offersTags = tags ? tags.length > 0 : hadTags || isError || asked === 'tag';
  const by: Grouping = asked === 'tag' && !offersTags ? 'category' : (asked ?? 'category');
  return {by, offersTags};
}
