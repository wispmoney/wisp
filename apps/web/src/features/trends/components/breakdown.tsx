import type {ScopedPeriodSpending, SpendingComparison} from '@wisp/contracts';
import {type ReactNode, type SyntheticEvent, useState} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {WordBone} from '@/components/core/line-bone';
import {ScrollArea} from '@/components/core/scroll-area';
import {SectionHeading} from '@/components/core/section-heading';
import {Tabs, TabsBone} from '@/components/core/tabs';
import {useWide} from '@/components/core/use-wide';
import {LoadingRows} from '@/components/shared/list-section';
import type {ReportChoice} from '@/features/banking/api/report-scope';
import type {ShownPeriod} from '@/features/banking/utils/shown-period';
import type {Failure} from '@/hooks/use-held-failure';

import type {useMerchants, useTagTotals} from '../api/report-reads';
import {usePrefetchReport} from '../api/use-prefetch-report';
import type {Grouping, useGrouping} from '../hooks/use-grouping';
import {type ShowsAll, TOP_ROWS} from '../hooks/use-show-all';
import type {TrendsSearch} from '../types/trends-search';
import {trendsRows} from '../utils/remembered-rows';
import {BreakdownText, CategoryRows, MerchantRows, TagRows} from './breakdown-rows';

const LABELS: Record<Grouping, string> = {category: 'Category', merchant: 'Merchant', tag: 'Tag'};
const COUNTS = {category: 'categories', merchant: 'merchants', tag: 'tagRows'} as const;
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
  shownBy: Grouping;
  isHeld: boolean;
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
  shownBy,
  isHeld,
  failure,
  hasTotalFailed,
  isShown,
  search,
  showsAll,
  onGroup,
}: BreakdownProps) {
  const wide = useWide();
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
  const count = remembered[COUNTS[shownBy]];
  const hasMore = shownBy !== 'category' && count > TOP_ROWS;
  const content = () => {
    if (!isByKnown)
      return <LoadingRows label='Loading your spending' count={remembered.categories} />;
    if (isShown && rows[shownBy]) return rows[shownBy];
    if (isShown && failure) {
      if (shownBy === 'category' && hasTotalFailed)
        return <BreakdownText>Your categories appear once your spending loads.</BreakdownText>;
      return (
        <FailedLoad showsCode title={`Couldn't load your ${THINGS[shownBy]}`} failure={failure} />
      );
    }
    return (
      <>
        {shownBy === 'tag' && (
          <BreakdownText>
            <WordBone className='w-48' />
          </BreakdownText>
        )}
        <LoadingRows label={`Loading spending by ${shownBy}`} count={hasMore ? TOP_ROWS : count} />
        {hasMore && (
          <Button variant='text' disabled className='invisible'>
            All {THINGS[shownBy]}
          </Button>
        )}
      </>
    );
  };
  const underTabs = <div aria-busy={isHeld || undefined}>{content()}</div>;
  const offered: Grouping[] = offersTags
    ? ['category', 'merchant', 'tag']
    : ['category', 'merchant'];
  return (
    <section
      aria-label={sectionName}
      data-opener-part='breakdown'
      className='wide:flex wide:max-h-side-height wide:flex-col short:max-h-none'
    >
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
      {wide ? (
        <ScrollArea
          key={`${shownBy} ${period.start} ${period.end}`}
          isBesidePage
          label={`Spending by ${shownBy}`}
          data-side-scroller=''
          className='-mx-3 min-h-0 flex-1'
          viewportClassName='px-3 pb-3'
        >
          {underTabs}
        </ScrollArea>
      ) : (
        underTabs
      )}
    </section>
  );
}
