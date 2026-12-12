import {linkOptions} from '@tanstack/react-router';
import {
  type PeriodSpending,
  type SpendingComparison,
  isBankTransactionCategory,
} from '@wisp/contracts';
import {useEffect, useState} from 'react';

import {MerchantLogoTile} from '@/features/banking/components/merchant-logo-tile';
import {BANK_TRANSACTION_CATEGORY_META} from '@/features/banking/utils/bank-transaction-category-meta';
import {categoryLabel} from '@/features/dashboard/utils/format';
import {toCents} from '@/features/dashboard/utils/money';

import type {InsightsSubPageSearch} from '../types/insights-search';
import {insightsRows, rememberInsightsRows} from '../utils/remembered-rows';
import {biggestChange, rowChange} from '../utils/spending-changes';
import {NEUTRAL_SLICE_COLOR, spendingSlices} from '../utils/spending-slices';
import type {SpendingRow} from './spending-rows';
import {SpendingShares, SpendingSharesLoading} from './spending-shares';

export function CategorySpending({
  spending,
  comparison,
  search,
}: {
  spending: PeriodSpending | undefined;
  comparison: SpendingComparison;
  /** The shown period and comparison, which a category's page opens with. */
  search: InsightsSubPageSearch;
}) {
  const [remembered] = useState(() => insightsRows().categories);
  const count = spending?.categories.length ?? 0;
  useEffect(() => {
    if (count > 0) rememberInsightsRows({categories: count});
  }, [count]);
  if (!spending)
    return <SpendingSharesLoading count={remembered} label='Loading spending by category' />;
  if (count === 0)
    return (
      <p className='pt-3 text-body-small text-muted-foreground'>No spending in this period.</p>
    );

  const rows = spending.categories.map((item): SpendingRow => {
    const category = isBankTransactionCategory(item.category) ? item.category : null;
    return {
      key: item.category,
      label: categoryLabel(item.category),
      cents: toCents(item.spending),
      icon: (
        <MerchantLogoTile
          transaction={{merchantLogoUrl: null, category, cashFlowTreatment: 'EXPENSE'}}
        />
      ),
      change: rowChange(item, spending, comparison),
      link: linkOptions({
        to: '/insights/categories/$category',
        params: {category: item.category},
        search,
      }),
    };
  });
  // Listed nowhere, but a category that fell to nothing can be the biggest change.
  const unspent = spending.unspentCategories.map((item) => ({
    label: categoryLabel(item.category),
    change: rowChange({...item, isNew: false}, spending, comparison),
  }));
  // Refunds can take a category below zero; every share is of the rest.
  const spent = rows.filter(({cents}) => cents > 0);
  const total = spent.reduce((sum, {cents}) => sum + cents, 0);
  const slices = spendingSlices(
    spent.map(({key, label, cents}) => ({
      key,
      label,
      cents,
      color: isBankTransactionCategory(key)
        ? BANK_TRANSACTION_CATEGORY_META[key].color
        : NEUTRAL_SLICE_COLOR,
    })),
    {cents: total, count: spent.length},
    {one: 'category', many: 'categories'},
  );
  return (
    <SpendingShares
      name='Share by category'
      currency={spending.baseCurrency}
      biggest={biggestChange([...rows, ...unspent], spending, comparison)}
      {...{rows, slices, total}}
    />
  );
}
