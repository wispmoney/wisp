import type {ScopedMerchantGroupsResponse} from '@wisp/contracts';
import {type ReactNode, useEffect, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {EmptyText} from '@/components/core/empty-text';
import {FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {BoneOver} from '@/components/core/line-bone';
import {ListEnd} from '@/components/core/list-end';
import {RowBones} from '@/components/core/row-bones';
import {useRetry} from '@/components/core/use-retry';
import {LoadingRows} from '@/components/shared/list-section';
import {MerchantMark} from '@/features/banking/components/merchant-mark';
import {ROWS_AT_ONCE, keptGrownList, useGrownList} from '@/hooks/use-grown-list';
import {type Failure, useHeldFailure} from '@/hooks/use-held-failure';
import {useLeavePage} from '@/hooks/use-opener';
import {useShownEntry} from '@/hooks/use-shown-entry';
import {withoutIbans} from '@/utils/account-numbers';
import {wasToasted} from '@/utils/api';
import {countLabel} from '@/utils/count-label';
import {formatMoney, toCents} from '@/utils/money';

import {
  type CategoryMerchantsRead,
  TOP_MERCHANTS,
  useAllCategoryMerchants,
} from '../api/report-reads';
import type {CategorySearch} from '../types/trends-search';
import {rememberTrendsRows} from '../utils/remembered-rows';
import {BreakdownSection} from './report-frame';
import {PART, ReportRows} from './report-rows';

const NAME = 'Top merchants';

const allLabel = (count: number) => `All ${count.toLocaleString()} merchants`;

const FAILED = "Couldn't load more. Try again";

const LineRoom = ({children}: {children: ReactNode}) => (
  <HoldRoom
    room={[
      <Button key='failed' variant='text'>
        {FAILED}
      </Button>,
    ]}
  >
    {children}
  </HoldRoom>
);

export const MoreMerchantsBone = () => (
  <LineRoom>
    <BoneOver>
      <Button variant='text'>{allLabel(88)}</Button>
    </BoneOver>
  </LineRoom>
);

function MoreMerchants({
  count,
  isLoading,
  failure,
  onOpen,
}: {
  count: number;
  isLoading: boolean;
  failure: Failure | undefined;
  onOpen: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const {retrying, tries, retry: press} = useRetry(root, failure?.retry ?? onOpen);
  const isBusy = isLoading || retrying;
  const hasFailed = failure !== undefined && !isBusy;
  return (
    <div ref={root}>
      <LineRoom>
        <span key={tries} role='alert' className='sr-only'>
          {hasFailed && "Couldn't load all merchants."}
        </span>
        <Button
          variant='text'
          tone={hasFailed ? 'negative' : 'action'}
          busy={isBusy}
          busyLabel='Loading…'
          onClick={press}
        >
          {failure ? FAILED : allLabel(count)}
        </Button>
      </LineRoom>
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
  mayHaveUncounted,
}: {
  answer: ScopedMerchantGroupsResponse | undefined;
  failure: Failure | undefined;
  read: CategoryMerchantsRead;
  round: string;
  search: CategorySearch;
  count: number;
  hadMore: boolean;
  mayHaveUncounted: boolean;
}) {
  const leave = useLeavePage();
  const shown = useShownEntry();
  const {count: opened, showMore: open} = useGrownList('category-merchants', round, TOP_MERCHANTS);
  const totalWithSpending = answer?.totalWithSpending ?? 0;
  const hasMore = totalWithSpending > TOP_MERCHANTS;
  const isOpen = hasMore && opened > TOP_MERCHANTS;
  const [pressedIn, setPressedIn] = useState<string>();
  const {data, read: pages} = useAllCategoryMerchants(read, isOpen);
  const all = isOpen ? data : undefined;
  const allFailure = useHeldFailure(pages, {scope: round});
  const merchants = (all ?? answer)?.merchants.filter(({spent}) => toCents(spent) > 0) ?? [];
  useEffect(() => {
    if (totalWithSpending > 0)
      rememberTrendsRows({
        categoryMerchants: Math.min(totalWithSpending, TOP_MERCHANTS),
        moreCategoryMerchants: Number(hasMore),
      });
  }, [totalWithSpending, hasMore]);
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
    const wasOpen = isOpen && pressedIn !== round;
    const rest = Math.min(totalWithSpending, ROWS_AT_ONCE) - TOP_MERCHANTS;
    if (wasOpen && !allFailure) return <LoadingRows label='Loading merchants' count={rest} />;
    const line = (
      <MoreMerchants
        count={totalWithSpending}
        isLoading={isOpen && !allFailure}
        failure={isOpen ? allFailure : undefined}
        onOpen={() => {
          setPressedIn(round);
          open();
        }}
      />
    );
    return wasOpen ? (
      <HoldRoom room={[<RowBones key='rows' still count={rest} />]}>{line}</HoldRoom>
    ) : (
      line
    );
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
          <FailedLoad title="Couldn't load merchants" failure={failure} />
        </HoldRoom>
      );
    if (!answer)
      return (
        <>
          <LoadingRows label='Loading merchants' count={count} />
          {hadMore && <MoreMerchantsBone />}
        </>
      );
    if (merchants.length === 0)
      return (
        <EmptyText
          title={`No merchants ${mayHaveUncounted ? 'count in totals ' : ''}in this period`}
        />
      );
    return (
      <>
        <ReportRows
          items={merchants}
          rowOf={(merchant) => {
            const {id, count, spent} = merchant;
            const link = {to: '.', search: {...search, merchant: id}} as const;
            return {
              key: id,
              label: withoutIbans(merchant.name),
              detail: countLabel(count, 'transaction'),
              amount: formatMoney(Number(spent), answer.baseCurrency),
              mark: <MerchantMark merchant={merchant} />,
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
    <BreakdownSection name={NAME} scrollsAs={`${NAME} ${round}`}>
      {rows()}
    </BreakdownSection>
  );
}
