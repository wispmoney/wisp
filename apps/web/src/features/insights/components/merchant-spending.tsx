import {linkOptions} from '@tanstack/react-router';
import type {PeriodSpending, SpendingComparison} from '@wisp/contracts';
import {useCallback, useEffect, useRef, useState} from 'react';

import {LoadMore} from '@/components/shared/load-more';
import {LoadErrorState} from '@/components/shared/state-message';
import {MerchantLogoTile} from '@/features/banking/components/merchant-logo-tile';
import {toCents} from '@/features/dashboard/utils/money';
import {useMerchantLogoStyle} from '@/hooks/use-merchant-logo-style';

import {TOP_MERCHANTS, useMerchantSpending} from '../api/use-merchant-spending';
import type {InsightsSearch} from '../types/insights-search';
import {logoSliceColor} from '../utils/logo-slice-color';
import {insightsRows, rememberInsightsRows} from '../utils/remembered-rows';
import {rowChange} from '../utils/spending-changes';
import type {SpendingPeriod} from '../utils/spending-period';
import {NEUTRAL_SLICE_COLOR, spendingSlices} from '../utils/spending-slices';
import type {SpendingRow} from './spending-rows';
import {SpendingShares, SpendingSharesLoading} from './spending-shares';

export function MerchantSpending({
  spending,
  waiting,
  period,
  comparison,
  today,
  search,
}: {
  /** What the rows compare with; they show without a change while it is missing. */
  spending: PeriodSpending | undefined;
  /** Whether `spending` is still on its way. */
  waiting: boolean;
  period: SpendingPeriod;
  comparison: SpendingComparison;
  today: string;
  /** The page's address, which a merchant's details open over. */
  search: InsightsSearch;
}) {
  const [logoStyle] = useMerchantLogoStyle();
  const [all, setAll] = useState(false);
  const [remembered] = useState(() => insightsRows().merchants);
  const {ranking, isError, error, refetch, isFetchingAll, isAllError, allError, refetchAll} =
    useMerchantSpending(period.interval, period.start, today, all);
  const count = ranking?.total ?? 0;
  useEffect(() => {
    if (count > 0) rememberInsightsRows({merchants: count});
  }, [count]);

  // The button leaves with the keyboard's focus on it, so the focus goes to the first merchant it added.
  const grown = (ranking?.merchants.length ?? 0) > TOP_MERCHANTS;
  const listRef = useRef<HTMLDivElement>(null);
  const focusAdded = useRef(false);
  useEffect(() => {
    if (!grown || !focusAdded.current) return;
    focusAdded.current = false;
    listRef.current?.querySelector<HTMLElement>(`li:nth-child(${TOP_MERCHANTS + 1}) a`)?.focus();
  }, [grown]);
  const loadAll = useCallback(async () => {
    if (all) await refetchAll();
    else setAll(true);
  }, [all, refetchAll]);

  if (isError)
    return (
      <LoadErrorState
        size='section'
        title="Couldn't load your merchants"
        error={error}
        onRetry={refetch}
      />
    );
  if (!ranking || (count === 0 && waiting))
    return (
      <>
        <SpendingSharesLoading
          count={Math.min(remembered, TOP_MERCHANTS)}
          label='Loading spending by merchant'
        />
        {remembered > TOP_MERCHANTS && (
          <div aria-hidden='true' className='invisible mt-1'>
            <LoadMore query={NOT_LOADING} label={allMerchants(remembered)} />
          </div>
        )}
      </>
    );
  if (count === 0)
    return (
      <p className='pt-3 text-body-small text-muted-foreground'>No spending in this period.</p>
    );

  const {merchants} = ranking;
  const rows = merchants.map((merchant): SpendingRow => ({
    key: merchant.id,
    label: merchant.name,
    cents: toCents(merchant.spending),
    icon: (
      <MerchantLogoTile
        transaction={{
          merchantLogoUrl: merchant.logoUrl,
          category: merchant.mainCategory,
          cashFlowTreatment: 'EXPENSE',
        }}
      />
    ),
    change: spending ? rowChange(merchant, spending, comparison) : null,
    link: linkOptions({
      to: '/insights',
      search: {...search, merchant: merchant.id},
      replace: true,
      resetScroll: false,
    }),
    selected: search.merchant === merchant.id,
  }));
  const total = toCents(ranking.spending);
  const slices = spendingSlices(
    rows.map(({key, label, cents}, index) => {
      const {logoColor} = merchants[index];
      return {
        key,
        label,
        cents,
        color: logoStyle === 'brand' && logoColor ? logoSliceColor(logoColor) : NEUTRAL_SLICE_COLOR,
      };
    }),
    {cents: total, count},
    {one: 'merchant', many: 'merchants'},
  );
  return (
    <div ref={listRef}>
      <SpendingShares
        name='Share by merchant'
        currency={ranking.baseCurrency}
        {...{rows, slices, total, spending, comparison}}
      />
      <div
        className='mt-1'
        onClickCapture={({detail}) => {
          focusAdded.current = detail === 0;
        }}
      >
        <LoadMore
          label={allMerchants(count)}
          query={{
            // Also when a sync between two pages of a long list left a merchant out: it can be asked for again.
            hasNextPage: count > merchants.length,
            isFetchingNextPage: isFetchingAll,
            isFetchNextPageError: isAllError && !isFetchingAll,
            error: allError,
            fetchNextPage: loadAll,
          }}
        />
      </div>
    </div>
  );
}

const allMerchants = (count: number) => `All ${count.toLocaleString()} merchants`;
/** Keeps the button's line while the merchants load. */
const NOT_LOADING = {
  hasNextPage: true,
  isFetchingNextPage: true,
  isFetchNextPageError: false,
  fetchNextPage: async () => {},
};
