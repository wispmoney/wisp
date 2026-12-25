import type {ScopedPeriodSpending, SpendingComparison} from '@wisp/contracts';
import {type ReactNode, type SyntheticEvent, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {WordBone} from '@/components/core/line-bone';
import {SectionHeading} from '@/components/core/section-heading';
import {Tabs, TabsBone} from '@/components/core/tabs';
import {useMeasured} from '@/components/core/use-measured';
import {LoadingRows} from '@/components/shared/list-section';
import type {ReportChoice} from '@/features/banking/api/report-scope';
import type {Failure} from '@/hooks/use-held-failure';

import type {useMerchants, useTagTotals} from '../api/report-reads';
import {usePrefetchReport} from '../api/use-prefetch-report';
import type {Grouping, useGrouping} from '../hooks/use-grouping';
import {type ShowsAll, TOP_ROWS} from '../hooks/use-show-all';
import type {TrendsSearch} from '../types/trends-search';
import {breakdownRooms, rememberTrendsRows, trendsRows} from '../utils/remembered-rows';
import type {ShownPeriod} from '../utils/shown-period';
import {BreakdownText, CategoryRows, MerchantRows, TagRows} from './breakdown-rows';

const LABELS: Record<Grouping, string> = {category: 'Category', merchant: 'Merchant', tag: 'Tag'};
const THINGS = {category: 'categories', merchant: 'merchants', tag: 'tags'} as const;

type BreakdownProps = {
  today: string;
  period: ShownPeriod;
  choice: ReportChoice;
  comparison: SpendingComparison;
  grouping: ReturnType<typeof useGrouping>;
  spending: ScopedPeriodSpending | undefined;
  merchants: ReturnType<typeof useMerchants>['data'];
  tags: ReturnType<typeof useTagTotals>['data'];
  failure: Failure | undefined;
  hasTotalFailed: boolean;
  isShown: boolean;
  search: TrendsSearch;
  showsAll: ShowsAll;
  onGroup: (by: TrendsSearch['by']) => void;
};

export function Breakdown({
  today,
  period,
  choice,
  comparison,
  grouping: {by, offersTags, isKnown, isByKnown, sectionName},
  spending,
  merchants,
  tags,
  failure,
  hasTotalFailed,
  isShown,
  search,
  showsAll,
  onGroup,
}: BreakdownProps) {
  const prefetch = usePrefetchReport(today);
  const [remembered] = useState(trendsRows);
  const readAhead = ({target}: SyntheticEvent) => {
    const tab = (target as HTMLElement).closest<HTMLElement>('[data-grouping]');
    const next = tab?.dataset.grouping;
    if (next === 'merchant' || next === 'tag') prefetch.grouping(choice, next);
  };
  const shared = {period, comparison};
  const {accounts} = choice;
  const rows: Record<Grouping, ReactNode> = {
    category: spending && <CategoryRows answer={spending} accounts={accounts} {...shared} />,
    merchant: merchants && (
      <MerchantRows answer={merchants} search={search} {...{spending, showsAll}} {...shared} />
    ),
    tag: tags && (
      <TagRows answer={tags} accounts={accounts} {...{spending, showsAll}} {...shared} />
    ),
  };
  const room = breakdownRooms[by];
  const measured = useRef<HTMLDivElement>(null);
  const isWhole = isByKnown && isShown && rows[by] && !showsAll.all;
  useMeasured(
    measured,
    isWhole ? by : null,
    () => [],
    (list) => rememberTrendsRows({[room.height]: list.getBoundingClientRect().height}),
  );
  const count = remembered[room.count];
  const hasMore = by !== 'category' && count > TOP_ROWS;
  const content = () => {
    if (!isByKnown)
      return <LoadingRows label='Loading your spending' count={remembered.categories} />;
    if (isShown && rows[by]) return <div ref={measured}>{rows[by]}</div>;
    if (isShown && failure) {
      if (by === 'category' && hasTotalFailed)
        return <BreakdownText>Your categories appear once your spending loads.</BreakdownText>;
      return <FailedLoad showsCode title={`Couldn't load your ${THINGS[by]}`} failure={failure} />;
    }
    return (
      <div
        className='overflow-hidden'
        style={remembered[room.height] ? {height: remembered[room.height]} : undefined}
      >
        {by === 'tag' && (
          <BreakdownText>
            <WordBone className='w-48' />
          </BreakdownText>
        )}
        <LoadingRows label={`Loading spending by ${by}`} count={hasMore ? TOP_ROWS : count} />
        {hasMore && (
          <Button variant='text' disabled className='invisible'>
            All {THINGS[by]}
          </Button>
        )}
      </div>
    );
  };
  const offered: Grouping[] = offersTags
    ? ['category', 'merchant', 'tag']
    : ['category', 'merchant'];
  return (
    <section aria-label={sectionName} data-opener-part='breakdown'>
      <SectionHeading title={isByKnown ? sectionName : <WordBone className='w-36' />} />
      <div className='pb-1.5' onPointerOver={readAhead} onFocus={readAhead}>
        {isKnown ? (
          <Tabs
            label='Group by'
            value={by}
            onValueChange={(next) =>
              onGroup(next === 'category' ? undefined : (next as 'merchant' | 'tag'))
            }
            items={offered.map((value) => ({value, label: LABELS[value], 'data-grouping': value}))}
          />
        ) : (
          <TabsBone />
        )}
      </div>
      {content()}
    </section>
  );
}
