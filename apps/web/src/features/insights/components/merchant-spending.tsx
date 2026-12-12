import {linkOptions} from '@tanstack/react-router';
import type {PeriodSpending, SpendingComparison} from '@wisp/contracts';
import {useEffect, useRef, useState} from 'react';

import {LoadErrorState} from '@/components/shared/state-message';
import {TextAction} from '@/components/shared/text-action';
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
  period,
  comparison,
  today,
  search,
}: {
  spending: PeriodSpending | undefined;
  period: SpendingPeriod;
  comparison: SpendingComparison;
  today: string;
  /** The page's address, which a merchant's details open over. */
  search: InsightsSearch;
}) {
  const [logoStyle] = useMerchantLogoStyle();
  const [all, setAll] = useState(false);
  const [remembered] = useState(() => insightsRows().merchants);
  const {ranking, rest, isError, error, refetch, restError, refetchRest} = useMerchantSpending(
    period.interval,
    period.start,
    today,
    all,
  );
  const count = ranking?.total ?? 0;
  useEffect(() => {
    if (count > 0) rememberInsightsRows({merchants: count});
  }, [count]);

  // "All merchants" leaves with the keyboard's focus on it, so the focus goes to the first merchant it added.
  const listRef = useRef<HTMLDivElement>(null);
  const focusRest = useRef(false);
  useEffect(() => {
    if (!rest || !focusRest.current) return;
    focusRest.current = false;
    listRef.current?.querySelector<HTMLElement>(`li:nth-child(${TOP_MERCHANTS + 1}) a`)?.focus();
  }, [rest]);

  if (isError)
    return (
      <LoadErrorState
        size='section'
        title="Couldn't load your merchants"
        error={error}
        onRetry={refetch}
      />
    );
  if (!ranking || !spending)
    return (
      <>
        <SpendingSharesLoading
          count={Math.min(remembered, TOP_MERCHANTS)}
          label='Loading spending by merchant'
        />
        {remembered > TOP_MERCHANTS && <AllMerchants count={remembered} loading />}
      </>
    );
  if (count === 0)
    return (
      <p className='pt-3 text-body-small text-muted-foreground'>No spending in this period.</p>
    );

  const top = new Set(ranking.merchants.map(({id}) => id));
  const merchants = [...ranking.merchants, ...(rest ?? []).filter(({id}) => !top.has(id))];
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
    change: rowChange(merchant, spending, comparison),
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
      <SpendingShares name='Share by merchant' {...{rows, slices, total, spending, comparison}} />
      {restError ? (
        <LoadErrorState
          size='section'
          title="Couldn't load the other merchants"
          error={restError}
          onRetry={refetchRest}
        />
      ) : (
        !rest &&
        count > ranking.merchants.length && (
          <AllMerchants
            count={count}
            busy={all}
            onOpen={(byKeyboard) => {
              focusRest.current = byKeyboard;
              setAll(true);
            }}
          />
        )
      )}
    </div>
  );
}

function AllMerchants({
  count,
  busy = false,
  loading = false,
  onOpen,
}: {
  count: number;
  busy?: boolean;
  /** Keeps its line while the merchants load. */
  loading?: boolean;
  onOpen?: (byKeyboard: boolean) => void;
}) {
  return (
    <TextAction
      aria-hidden={loading || undefined}
      disabled={loading}
      aria-busy={busy || undefined}
      onClick={(event) => onOpen?.(event.detail === 0)}
      className={loading ? 'invisible mt-1 -mr-2 ml-auto flex' : 'mt-1 -mr-2 ml-auto flex'}
    >
      All {count.toLocaleString()} merchants
    </TextAction>
  );
}
