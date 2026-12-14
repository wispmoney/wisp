import {linkOptions} from '@tanstack/react-router';
import type {PeriodSpending, SpendingComparison} from '@wisp/contracts';
import {useEffect, useState} from 'react';

import {LoadErrorState} from '@/components/shared/state-message';
import {MerchantLogoTile} from '@/features/banking/components/merchant-logo-tile';
import {toCents} from '@/features/dashboard/utils/money';
import {useMerchantLogoStyle} from '@/hooks/use-merchant-logo-style';

import {useMerchantSpending} from '../api/use-merchant-spending';
import type {InsightsSearch} from '../types/insights-search';
import {logoSliceColor} from '../utils/logo-slice-color';
import {insightsRows, rememberInsightsRows} from '../utils/remembered-rows';
import {biggestChange, rowChange} from '../utils/spending-changes';
import type {SpendingPeriod} from '../utils/spending-period';
import {NEUTRAL_SLICE_COLOR, spendingSlices} from '../utils/spending-slices';
import {TOP_ROWS, useShowAll} from '../utils/use-show-all';
import {ShowAll} from './show-all';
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
  const {all, showAll, listRef} = useShowAll();
  const [remembered] = useState(() => insightsRows().merchants);
  const {ranking, isError, error, refetch} = useMerchantSpending(
    period.interval,
    period.start,
    today,
  );
  const count = ranking?.total ?? 0;
  useEffect(() => {
    if (count > 0) rememberInsightsRows({merchants: count});
  }, [count]);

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
      <SpendingSharesLoading
        count={remembered}
        things='merchants'
        label='Loading spending by merchant'
      />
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
        rows={all ? rows : rows.slice(0, TOP_ROWS)}
        biggest={spending ? biggestChange(rows, spending, comparison) : null}
        {...{slices, total}}
      />
      {!all && <ShowAll count={count} things='merchants' onShow={showAll} />}
    </div>
  );
}
