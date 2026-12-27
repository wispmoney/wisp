import type {ScopedPeriodSpending} from '@wisp/contracts';
import {
  type ReactNode,
  type SyntheticEvent,
  useEffectEvent,
  useLayoutEffect,
  useState,
} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {WordBone} from '@/components/core/line-bone';
import {Tabs, TabsBone} from '@/components/core/tabs';
import {useWide} from '@/components/core/use-wide';
import {LoadingRows} from '@/components/shared/list-section';
import {useReportingCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {ROWS_AT_ONCE, useGrownList} from '@/hooks/use-grown-list';
import {type Failure, useHeldFailure} from '@/hooks/use-held-failure';
import {useHeldSwap} from '@/hooks/use-held-swap';
import type {KeptRoom} from '@/hooks/use-kept-room';

import {useMerchants, useTagTotals} from '../api/report-reads';
import {usePrefetchReport} from '../api/use-prefetch-report';
import {type Grouping, useGrouping} from '../hooks/use-grouping';
import type {TrendsSearch} from '../types/trends-search';
import {trendsRows} from '../utils/remembered-rows';
import {MerchantColumn} from './merchant-details';
import {flowAgainst} from './report-against';
import {BreakdownPlace, BreakdownSection, type ReportFigures} from './report-frame';
import {BreakdownText, PART} from './report-rows';
import {CategoryRows, MerchantRows, TagRows} from './spending-rows';
import {UncountedNote} from './uncounted-note';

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
  onMerchantClose: () => void;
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
  onMerchantClose,
}: SpendingBreakdownProps) {
  const {today, period, choice, round, isTogether} = figures;
  const against = flowAgainst(figures);
  const {by, offersTags, isKnown, isByKnown, sectionName} = useGrouping(search.by, isVisitInTime);
  const reporting = useReportingCurrency();
  const {data: merchants, read: merchantsRead} = useMerchants(today, choice, by === 'merchant');
  const {data: tags, read: tagsRead} = useTagTotals(today, choice, by === 'tag');
  const merchantsFailure = useHeldFailure(merchantsRead, {
    scope: round,
    section: {missing: !merchants, reads: [reporting]},
  });
  const tagsFailure = useHeldFailure(tagsRead, {
    scope: round,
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
  const keepPlace = useEffectEvent(() => room.keepPlace(columns));
  useLayoutEffect(() => {
    if (isGroupedReady) keepPlace();
  }, [by, isGroupedReady]);
  const grown = useGrownList(`${shownBy} ${round}`);
  const wide = useWide();
  const prefetch = usePrefetchReport(today);
  const [remembered] = useState(trendsRows);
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
  const count = remembered[COUNTS[shownBy]];
  const content = () => {
    if (!isByKnown)
      return <LoadingRows label='Loading your spending' count={remembered.categories} />;
    if (isShown && rows[shownBy]) return rows[shownBy];
    if (isShown && failure) {
      if (shownBy === 'category' && figures.failure)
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
        <LoadingRows
          label={`Loading spending by ${shownBy}`}
          count={Math.min(count, ROWS_AT_ONCE)}
        />
      </>
    );
  };
  const offered: Grouping[] = offersTags
    ? ['category', 'merchant', 'tag']
    : ['category', 'merchant'];
  const tabs = (
    <div className='pb-1.5' onPointerOver={readAhead} onFocus={readAhead}>
      {isKnown ? (
        <Tabs
          label='Group by'
          value={by}
          onValueChange={(next) => {
            room.keepWhole(columns);
            onGroup(next === 'category' ? undefined : (next as 'merchant' | 'tag'));
          }}
          items={offered.map((value) => ({value, label: LABELS[value], 'data-grouping': value}))}
        />
      ) : (
        <TabsBone />
      )}
    </div>
  );
  const isMerchantBeside = wide && search.merchant !== undefined;
  return (
    <BreakdownPlace
      columns={columns}
      label={isMerchantBeside ? 'Merchant' : sectionName}
      isTogether={isTogether}
      count={remembered.categories}
    >
      {isMerchantBeside ? (
        <MerchantColumn id={search.merchant!} onClose={onMerchantClose} />
      ) : (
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
      )}
    </BreakdownPlace>
  );
}
