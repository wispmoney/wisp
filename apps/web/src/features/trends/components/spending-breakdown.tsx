import type {ScopedPeriodSpending} from '@wisp/contracts';
import {type ReactNode, type SyntheticEvent, useRef, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {WordBone} from '@/components/core/line-bone';
import {type PanelPlace, SidePlace} from '@/components/core/side-place';
import {Tabs, TabsBone} from '@/components/core/tabs';
import {useWide} from '@/components/core/use-wide';
import {LoadingRows} from '@/components/shared/list-section';
import {useReportingCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {ROWS_AT_ONCE, useGrownList} from '@/hooks/use-grown-list';
import {type Failure, useHeldFailure} from '@/hooks/use-held-failure';
import {useHeldSwap} from '@/hooks/use-held-swap';
import {type KeptRoom, useSettledRoom} from '@/hooks/use-kept-room';
import {cn} from '@/utils/cn';

import {useMerchants, useTagTotals} from '../api/report-reads';
import {usePrefetchReport} from '../api/use-prefetch-report';
import {type Grouping, useGrouping} from '../hooks/use-grouping';
import type {TrendsSearch} from '../types/trends-search';
import {hasTrendsRows, trendsRows} from '../utils/remembered-rows';
import {flowAgainst} from './report-against';
import {BreakdownPlace, BreakdownSection, type ReportFigures} from './report-frame';
import {BreakdownText, PART} from './report-rows';
import {CategoryRows, MerchantRows, TagRows} from './spending-rows';
import {UncountedNote} from './uncounted-note';

const UNDER_TABS = 'pb-1.5';
const LABELS: Record<Grouping, string> = {category: 'Category', merchant: 'Merchant', tag: 'Tag'};
const COUNTS = {category: 'categories', merchant: 'merchants', tag: 'tagRows'} as const;
const THINGS = {category: 'categories', merchant: 'merchants', tag: 'tags'} as const;

type SpendingBreakdownProps = {
  figures: ReportFigures;
  columns: HTMLElement | null;
  room: KeptRoom;
  search: TrendsSearch;
  isVisitInTime: boolean;
  spending: ScopedPeriodSpending | undefined;
  categoriesFailure: Failure | undefined;
  onGroup: (by: TrendsSearch['by']) => void;
  merchantPanel: PanelPlace;
};

export function SpendingBreakdown({
  figures,
  columns,
  room,
  search,
  isVisitInTime,
  spending,
  categoriesFailure,
  onGroup,
  merchantPanel,
}: SpendingBreakdownProps) {
  const {today, period, choice, round, isTogether} = figures;
  const against = flowAgainst(figures);
  const {by, offersTags, isKnown, isByKnown, sectionName} = useGrouping(search.by, isVisitInTime);
  const reporting = useReportingCurrency();
  const {data: merchants, read: merchantsRead} = useMerchants(today, choice, by === 'merchant');
  const {data: tags, read: tagsRead} = useTagTotals(today, choice, by === 'tag');
  const merchantsFailure = useHeldFailure(merchantsRead, {
    scope: `${round} ${by}`,
    section: {missing: !merchants, reads: [reporting]},
  });
  const tagsFailure = useHeldFailure(tagsRead, {
    scope: `${round} ${by}`,
    section: {missing: !tags, reads: [reporting]},
  });
  const hasSettled = (answer: unknown, failed: unknown) => Boolean(answer ?? failed);
  const isSpendingSettled = hasSettled(spending, categoriesFailure);
  const ready = {
    category: isSpendingSettled,
    merchant: isSpendingSettled && hasSettled(merchants, merchantsFailure),
    tag: isSpendingSettled && hasSettled(tags, tagsFailure),
  };
  const isGroupedReady = ready[by];
  const {key: shownBy, isHeld} = useHeldSwap(by, {scope: round, ready});
  const failures = {category: categoriesFailure, merchant: merchantsFailure, tag: tagsFailure};
  const failure = failures[shownBy];
  const isShown = isGroupedReady || isHeld;
  const tabsPlace = useRef<HTMLDivElement>(null);
  useSettledRoom(room, columns, {
    isSettled: isGroupedReady && !isTogether,
    answer: `${round} ${by}`,
    start: tabsPlace,
  });
  const grown = useGrownList('report', `${shownBy} ${round}`);
  const wide = useWide();
  const prefetch = usePrefetchReport(today);
  const [remembered] = useState(trendsRows);
  const [isCountKnown] = useState(() => hasTrendsRows([COUNTS[shownBy]]));
  const readAhead = ({target}: SyntheticEvent) => {
    const tab = (target as HTMLElement).closest<HTMLElement>('[data-grouping]');
    const next = tab?.dataset.grouping;
    if (next === 'merchant' || next === 'tag') prefetch.grouping(choice, next);
  };
  const shared = {period, against};
  const {accounts} = choice;
  const rows: Record<Grouping, ReactNode> = {
    category: spending && (
      <CategoryRows answer={spending} accounts={accounts} compare={search.compare} {...shared} />
    ),
    merchant: merchants && (
      <MerchantRows answer={merchants} search={search} {...{spending, grown}} {...shared} />
    ),
    tag: tags && <TagRows answer={tags} accounts={accounts} {...{spending, grown}} {...shared} />,
  };
  const count = Math.min(remembered[COUNTS[shownBy]], ROWS_AT_ONCE);
  const isMarked = shownBy !== 'tag';
  const taggedLine = shownBy === 'tag' && (
    <BreakdownText>
      <WordBone words='€100.00 tagged · 10% of your spending' />
    </BreakdownText>
  );
  const content = () => {
    if (!isByKnown)
      return <LoadingRows label='Loading your spending' count={remembered.categories} />;
    if (isShown && rows[shownBy]) return rows[shownBy];
    if (isShown && failure) {
      if (shownBy === 'category' && figures.failure)
        return <BreakdownText>Your categories appear once your spending loads.</BreakdownText>;
      return <FailedLoad title={`Couldn't load your ${THINGS[shownBy]}`} failure={failure} />;
    }
    return (
      <>
        {taggedLine}
        <LoadingRows label={`Loading spending by ${shownBy}`} count={count} marked={isMarked} />
      </>
    );
  };
  const offered: Grouping[] = offersTags
    ? ['category', 'merchant', 'tag']
    : ['category', 'merchant'];
  const tabs = (
    <div
      ref={tabsPlace}
      className={cn('scroll-mt-(--group-top)', UNDER_TABS)}
      onPointerOver={readAhead}
      onFocus={readAhead}
    >
      {isKnown ? (
        <Tabs
          label='Group by'
          value={by}
          onValueChange={(next) => {
            room.keepPlace(columns);
            onGroup(next === 'category' ? undefined : (next as 'merchant' | 'tag'));
          }}
          items={offered.map((value) => ({value, label: LABELS[value], 'data-grouping': value}))}
        />
      ) : (
        <TabsBone />
      )}
    </div>
  );
  const section = (
    <BreakdownSection
      name={sectionName}
      title={isByKnown ? sectionName : <WordBone className='w-36' />}
      tabs={tabs}
      scrollsAs={`${shownBy} ${round}`}
      scrollLabel={`Spending by ${shownBy}`}
      isBusy={isHeld}
      note={isShown && <UncountedNote endsList figures={figures} part={PART} />}
    >
      {content()}
    </BreakdownSection>
  );
  return (
    <BreakdownPlace
      columns={columns}
      label={sectionName}
      isTogether={isTogether}
      count={isCountKnown ? count : remembered.categories}
      marked={isMarked}
      aboveRows={
        <>
          <div className={UNDER_TABS}>
            <TabsBone />
          </div>
          {taggedLine}
        </>
      }
    >
      {wide ? <SidePlace list={section} panel={merchantPanel} /> : section}
    </BreakdownPlace>
  );
}
