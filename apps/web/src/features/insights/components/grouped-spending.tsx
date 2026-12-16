import type {PeriodSpending, SpendingComparison} from '@wisp/contracts';
import {useEffect, useState} from 'react';

import {PageSection} from '@/components/shared/page-section';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {useGetTags} from '@/features/banking/api/use-notes-and-tags';

import {usePrefetchSpending} from '../api/use-prefetch-spending';
import type {InsightsSearch} from '../types/insights-search';
import {insightsRows, rememberInsightsRows} from '../utils/remembered-rows';
import type {SpendingPeriod} from '../utils/spending-period';
import {CategorySpending} from './category-spending';
import {MerchantSpending} from './merchant-spending';
import {TagSpending} from './tag-spending';

type Grouping = 'category' | NonNullable<InsightsSearch['by']>;

export function GroupedSpending({
  spending,
  failed,
  period,
  comparison,
  today,
  search,
  onChange,
}: {
  /** Undefined while it loads, and when it `failed`. */
  spending: PeriodSpending | undefined;
  failed: boolean;
  period: SpendingPeriod;
  comparison: SpendingComparison;
  today: string;
  search: InsightsSearch;
  onChange: (next: Pick<InsightsSearch, 'by'>) => void;
}) {
  const prefetch = usePrefetchSpending(today);
  const aboutToGroup = (next: InsightsSearch['by']) => ({
    onPointerEnter: () => prefetch.grouping(period, next),
    onFocus: () => prefetch.grouping(period, next),
  });
  const {tags, isError: tagsUnknown} = useGetTags();
  const [hadTags] = useState(() => insightsRows().tags > 0);
  useEffect(() => {
    if (tags) rememberInsightsRows({tags: tags.length});
  }, [tags]);
  // While the tags can't be read the choice stays, so an owner who has some still reaches their spending.
  const offersTags = tags ? tags.length > 0 : hadTags || tagsUnknown || search.by === 'tag';
  const by: Grouping = search.by === 'tag' && !offersTags ? 'category' : (search.by ?? 'category');
  const shown = {spending, waiting: !spending && !failed, period, comparison, today};
  return (
    <PageSection
      title={`By ${by}`}
      wrap
      aside={
        <ToggleGroup
          type='single'
          variant='segment'
          size='segment'
          value={by}
          onValueChange={(next) => {
            if (next)
              onChange({by: next === 'category' ? undefined : (next as 'merchant' | 'tag')});
          }}
          aria-label='Group by'
          className='flex-wrap justify-start'
        >
          <ToggleGroupItem value='category'>Category</ToggleGroupItem>
          <ToggleGroupItem value='merchant' {...aboutToGroup('merchant')}>
            Merchant
          </ToggleGroupItem>
          {offersTags && (
            <ToggleGroupItem value='tag' {...aboutToGroup('tag')}>
              Tag
            </ToggleGroupItem>
          )}
        </ToggleGroup>
      }
    >
      {by === 'category' && failed && (
        <p className='pt-3 text-body-small text-muted-foreground'>
          Your categories appear once your spending loads.
        </p>
      )}
      {by === 'category' && !failed && (
        <CategorySpending
          spending={spending}
          comparison={comparison}
          search={{
            period: period.interval === 'year' ? Number(period.at) : period.at,
            compare: search.compare,
          }}
        />
      )}
      {by === 'merchant' && <MerchantSpending {...shown} search={search} />}
      {by === 'tag' && <TagSpending {...shown} />}
    </PageSection>
  );
}
