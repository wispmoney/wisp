import type {ScopedMerchantGroupsResponse} from '@wisp/contracts';
import {useEffect, useRef} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {BoneOver} from '@/components/core/line-bone';
import {ListEnd} from '@/components/core/list-end';
import {RowBones} from '@/components/core/row-bones';
import {useRetry} from '@/components/core/use-retry';
import {LoadingRows} from '@/components/shared/list-section';
import {MerchantMark} from '@/features/banking/components/merchant-mark';
import {countLabel} from '@/features/merchants/utils/merchant-format';
import {keptGrownList, useGrownList} from '@/hooks/use-grown-list';
import {type Failure, useHeldFailure} from '@/hooks/use-held-failure';
import {useLeavePage} from '@/hooks/use-opener';
import {useShownEntry} from '@/hooks/use-shown-entry';
import {wasToasted} from '@/utils/api';
import {formatMoney, toCents} from '@/utils/money';

import {
  type CategoryMerchantsRead,
  TOP_MERCHANTS,
  useAllCategoryMerchants,
} from '../api/report-reads';
import type {CategorySearch} from '../types/trends-search';
import {rememberTrendsRows} from '../utils/remembered-rows';
import {BreakdownSection} from './report-frame';
import {BreakdownText, PART, ReportRows} from './report-rows';

const NAME = 'Top merchants';

const allLabel = (count: number) => `All ${count.toLocaleString()} merchants`;

export const MoreMerchantsBone = () => (
  <BoneOver>
    <Button variant='text'>{allLabel(88)}</Button>
  </BoneOver>
);

function MoreMerchants({
  count,
  isLoading,
  onOpen,
}: {
  count: number;
  isLoading: boolean;
  onOpen: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const {retry: open} = useRetry(root, onOpen);
  return (
    <div ref={root}>
      <Button variant='text' busy={isLoading} busyLabel='Loading…' onClick={open}>
        {allLabel(count)}
      </Button>
    </div>
  );
}

export function CategoryMerchants({
  answer,
  failure,
  read,
  round,
  search,
  count,
  hadMore,
}: {
  answer: ScopedMerchantGroupsResponse | undefined;
  failure: Failure | undefined;
  read: CategoryMerchantsRead;
  round: string;
  search: CategorySearch;
  count: number;
  hadMore: boolean;
}) {
  const leave = useLeavePage();
  const shown = useShownEntry();
  const {count: opened, showMore: open} = useGrownList('category-merchants', round, TOP_MERCHANTS);
  const withSpending = answer?.withSpending ?? 0;
  const hasMore = withSpending > TOP_MERCHANTS;
  const isOpen = hasMore && opened > TOP_MERCHANTS;
  const {data, read: pages} = useAllCategoryMerchants(read, isOpen);
  const all = isOpen ? data : undefined;
  const allFailure = useHeldFailure(pages, {scope: round});
  const merchants = (all ?? answer)?.merchants.filter(({spent}) => toCents(spent) > 0) ?? [];
  useEffect(() => {
    if (withSpending > 0)
      rememberTrendsRows({
        categoryMerchants: Math.min(withSpending, TOP_MERCHANTS),
        moreCategoryMerchants: Number(hasMore),
      });
  }, [withSpending, hasMore]);
  const end = () => {
    if (!hasMore) return null;
    if (all)
      return (
        <ListEnd
          pages={pages}
          loaded={merchants.length}
          noun='merchants'
          failure={
            pages.isFetchNextPageError && !wasToasted(pages.error)
              ? "Couldn't load more merchants."
              : null
          }
        />
      );
    if (isOpen && allFailure)
      return <FailedLoad size='line' title="Couldn't load all merchants" failure={allFailure} />;
    return <MoreMerchants count={withSpending} isLoading={isOpen} onOpen={open} />;
  };
  const rows = () => {
    if (!answer && failure)
      return (
        <HoldRoom
          room={[
            <div key='rows'>
              <RowBones still count={count} />
              {hadMore && <MoreMerchantsBone />}
            </div>,
          ]}
        >
          <FailedLoad showsCode title="Couldn't load merchants" failure={failure} />
        </HoldRoom>
      );
    if (!answer)
      return (
        <>
          <LoadingRows label='Loading merchants' count={count} />
          {hadMore && <MoreMerchantsBone />}
        </>
      );
    if (merchants.length === 0) return <BreakdownText>No merchants in this period.</BreakdownText>;
    return (
      <>
        <ReportRows
          items={merchants}
          rowOf={({id, name, count, spent, ...merchant}) => {
            const link = {to: '.', search: {...search, merchant: id}} as const;
            return {
              key: id,
              label: name,
              detail: countLabel(count, 'transaction'),
              amount: formatMoney(Number(spent), answer.baseCurrency),
              mark: <MerchantMark merchant={{name, ...merchant}} />,
              link,
              isOpen: search.merchant === id,
              onOpen: () =>
                leave(
                  {part: PART, name: id},
                  {
                    ...link,
                    state: {...keptGrownList(shown), merchantOpened: true},
                    resetScroll: false,
                  },
                ),
            };
          }}
        />
        {end()}
      </>
    );
  };
  return (
    <BreakdownSection name={NAME} scrollsAs={NAME}>
      {rows()}
    </BreakdownSection>
  );
}
